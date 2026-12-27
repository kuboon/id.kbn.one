/**
 * The OpenID Connect layer over the OAuth authorization server: which scopes
 * mean what, which claims they release, and how a request asks for the user to
 * sign in again.
 *
 * The IdP keeps no email address and no profile beyond a nickname, so
 * `openid` and `profile` are the only scopes with a meaning here. `email` is
 * dropped from the granted scope, not answered with an empty value.
 */

import { idpOrigin } from "../../config.ts";
import { getNickname } from "../profile.ts";

export const OPENID_SCOPE = "openid";
export const PROFILE_SCOPE = "profile";
const OIDC_SCOPES = [OPENID_SCOPE, PROFILE_SCOPE];

/**
 * The resource an access token is for when the client names none: the IdP
 * itself, whose only such resource is the UserInfo endpoint.
 */
export const USERINFO_RESOURCE = idpOrigin;

const scopeList = (scope: string): string[] =>
  scope.split(/\s+/).filter((s) => s.length > 0);

export const hasScope = (scope: string, wanted: string): boolean =>
  scopeList(scope).includes(wanted);

/** What of `scope` a sign-in gets: scopes unknown here are ignored (§3.1.2.1). */
export const signInScope = (scope: string): string =>
  OIDC_SCOPES.filter((s) => hasScope(scope, s)).join(" ");

/** The claims about a user that `scope` releases, for ID token and UserInfo. */
export const userClaims = async (
  userId: string,
  scope: string,
): Promise<Record<string, string>> => {
  const claims: Record<string, string> = { sub: userId };
  if (hasScope(scope, PROFILE_SCOPE)) {
    const nickname = await getNickname(userId);
    // `name` too: it is the one most clients display.
    if (nickname) Object.assign(claims, { name: nickname, nickname });
  }
  return claims;
};

/** An error to send back to the client from the authorization endpoint. */
export interface SignInRequestError {
  error: string;
  description?: string;
}

/**
 * Read the sign-in options of an authentication request (OpenID Connect Core
 * §3.1.2.1). `minAuthTime` is the earliest sign-in (epoch seconds) that will
 * do: now for `prompt=login`, `max_age` seconds back otherwise.
 */
export const readSignInOptions = (
  q: URLSearchParams,
  now = Math.floor(Date.now() / 1000),
): { nonce?: string; minAuthTime?: number } | SignInRequestError => {
  if (q.has("request")) return { error: "request_not_supported" };
  if (q.has("request_uri")) return { error: "request_uri_not_supported" };
  const mode = q.get("response_mode");
  if (mode && mode !== "query") {
    return {
      error: "invalid_request",
      description: "response_mode must be query",
    };
  }

  const prompt = scopeList(q.get("prompt") ?? "");
  // Whether the browser is signed in shows only once the page has its DPoP
  // key, and consent is asked every time: nothing can be done silently.
  if (prompt.includes("none")) return { error: "interaction_required" };

  let minAuthTime: number | undefined;
  const maxAge = q.get("max_age");
  if (maxAge) {
    if (!/^\d{1,9}$/.test(maxAge)) {
      return {
        error: "invalid_request",
        description: "max_age must be a number of seconds",
      };
    }
    minAuthTime = now - Number(maxAge);
  }
  // Choosing an account means signing in as it, so the two are one here.
  if (prompt.includes("login") || prompt.includes("select_account")) {
    minAuthTime = now;
  }
  return { nonce: q.get("nonce") ?? undefined, minAuthTime };
};
