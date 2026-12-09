/**
 * Google sign-in (OpenID Connect, authorization code flow with PKCE).
 *
 * The browser already holds a DPoP session before it signs in, and a Google
 * sign-in has to end up on that same session, exactly as a passkey sign-in
 * does. The trip through Google is a pair of top-level navigations, though, and
 * a navigation carries no DPoP proof. So the session is remembered on the
 * server instead:
 *
 *   1. `POST /google/start` (DPoP) stores `{ thumbprint, codeVerifier, nonce,
 *      returnTo }` under a fresh random `state` and answers with Google's
 *      authorization URL; the page then navigates there.
 *   2. `GET /google/callback?code&state` consumes that `state` (once), trades
 *      the code for an ID token, maps its `sub` to a userId — creating one on
 *      the first sign-in — and sets that userId on the remembered session.
 *
 * The ID token arrives straight from Google's token endpoint over TLS in
 * answer to our own authenticated request, which OpenID Connect Core §3.1.3.7
 * accepts in place of checking its signature. Its claims are still checked:
 * issuer, audience, expiry and our nonce.
 *
 * @module
 */

import { s256Challenge } from "./oauth/pkce.ts";

export const GOOGLE_AUTHORIZATION_ENDPOINT =
  "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];

/** The path Google redirects back to, relative to the IdP's origin. */
export const GOOGLE_CALLBACK_PATH = "/google/callback";

export interface GoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
}

/** What `/google/start` leaves behind for the callback. */
export interface GoogleAuthState {
  /** The DPoP session (its key thumbprint) to sign in. */
  thumbprint: string;
  codeVerifier: string;
  nonce: string;
  /** Same-origin path to send the browser back to afterwards. */
  returnTo: string;
  /**
   * Set when a signed-in user is linking Google to their account rather than
   * signing in: the Google account is attached to this userId instead.
   */
  linkUserId?: string;
}

/**
 * A link that waits for the user's go-ahead because it would take the Google
 * account away from another user who has no passkey to fall back on.
 */
export interface GoogleTransfer {
  /** The user the Google account moves to. */
  userId: string;
  sub: string;
  /** The user who holds it now. */
  fromUserId: string;
  /** The DPoP session that started the link: it must still be `userId`'s. */
  thumbprint: string;
  returnTo: string;
}

const randomToken = (bytes = 32): string =>
  crypto.getRandomValues(new Uint8Array(bytes)).toBase64({
    alphabet: "base64url",
    omitPadding: true,
  });

export const newState = (): string => randomToken();

/** A fresh PKCE verifier and OIDC nonce for one sign-in. */
export const newAuthSecrets = () => ({
  codeVerifier: randomToken(48),
  nonce: randomToken(),
});

/**
 * Only a path on this origin: `/...`, and not `//host` or `/\host`, which a
 * browser would read as another origin. Anything else falls back to `/me`.
 */
export const safeReturnTo = (value: unknown): string => {
  if (typeof value !== "string") return "/me";
  if (!value.startsWith("/") || value.startsWith("//")) return "/me";
  if (value.includes("\\")) return "/me";
  for (const char of value) {
    if (char.charCodeAt(0) < 0x20 || char === "\u007f") return "/me";
  }
  return value;
};

export const redirectUriFor = (idpOrigin: string): string =>
  new URL(GOOGLE_CALLBACK_PATH, idpOrigin).href;

export const buildAuthorizationUrl = async (
  config: GoogleOAuthConfig,
  params: {
    redirectUri: string;
    state: string;
    codeVerifier: string;
    nonce: string;
  },
): Promise<string> => {
  const url = new URL(GOOGLE_AUTHORIZATION_ENDPOINT);
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: params.redirectUri,
    response_type: "code",
    // `sub` is all the IdP needs; no profile or email is asked for.
    scope: "openid",
    state: params.state,
    nonce: params.nonce,
    code_challenge: await s256Challenge(params.codeVerifier),
    code_challenge_method: "S256",
    // Let someone signed in to several Google accounts pick one.
    prompt: "select_account",
  }).toString();
  return url.href;
};

export class GoogleSignInError extends Error {}

interface IdTokenClaims {
  iss?: unknown;
  aud?: unknown;
  sub?: unknown;
  exp?: unknown;
  nonce?: unknown;
}

const decodeJwtPayload = (jwt: string): IdTokenClaims => {
  const parts = jwt.split(".");
  if (parts.length !== 3) throw new GoogleSignInError("Malformed ID token");
  try {
    const bytes = Uint8Array.fromBase64(parts[1], { alphabet: "base64url" });
    return JSON.parse(new TextDecoder().decode(bytes)) as IdTokenClaims;
  } catch {
    throw new GoogleSignInError("Malformed ID token");
  }
};

/** Check the claims of an ID token and return its subject (`sub`). */
export const verifyIdTokenClaims = (
  idToken: string,
  { clientId, nonce, now = Date.now() }: {
    clientId: string;
    nonce: string;
    now?: number;
  },
): string => {
  const claims = decodeJwtPayload(idToken);
  if (typeof claims.iss !== "string" || !GOOGLE_ISSUERS.includes(claims.iss)) {
    throw new GoogleSignInError("Unexpected ID token issuer");
  }
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audiences.includes(clientId)) {
    throw new GoogleSignInError("ID token is not for this client");
  }
  if (typeof claims.exp !== "number" || claims.exp * 1000 <= now) {
    throw new GoogleSignInError("ID token has expired");
  }
  if (claims.nonce !== nonce) {
    throw new GoogleSignInError("ID token nonce does not match");
  }
  if (typeof claims.sub !== "string" || !claims.sub) {
    throw new GoogleSignInError("ID token has no subject");
  }
  return claims.sub;
};

/** Trade an authorization code for the verified Google subject. */
export const exchangeCode = async (
  config: GoogleOAuthConfig,
  params: {
    code: string;
    codeVerifier: string;
    redirectUri: string;
    nonce: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<string> => {
  const response = await fetchImpl(GOOGLE_TOKEN_ENDPOINT, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      accept: "application/json",
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: params.code,
      code_verifier: params.codeVerifier,
      redirect_uri: params.redirectUri,
      client_id: config.clientId,
      client_secret: config.clientSecret,
    }),
  });
  if (!response.ok) {
    throw new GoogleSignInError(
      `Google token endpoint answered ${response.status}`,
    );
  }
  const body = await response.json() as { id_token?: unknown };
  if (typeof body.id_token !== "string") {
    throw new GoogleSignInError("Google returned no ID token");
  }
  return verifyIdTokenClaims(body.id_token, {
    clientId: config.clientId,
    nonce: params.nonce,
  });
};
