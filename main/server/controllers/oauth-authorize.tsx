/**
 * OAuth 2.1 / OpenID Connect authorization endpoint (interactive).
 *
 *   GET  /oauth/authorize         — validate params + resolve the client (DCR or CIMD),
 *                                    then render the passkey-login + consent
 *                                    page (`<OAuthAuthorize />` clientEntry).
 *   GET  /oauth/authorize?resume=… — the same page for a request validated
 *                                    before, after signing in elsewhere.
 *   POST /oauth/authorize/approve — (DPoP + signed-in user) turn the approved
 *                                    request into an authorization code and
 *                                    return the redirect back to the client.
 */

import { css } from "@remix-run/component";
import * as tw from "@remix-kbn/daisyui/tw";
import type { RequestContext } from "@remix-run/fetch-router";
import { type } from "arktype";

import type { UserApiContext } from "../middlewares.ts";

import { OAuthAuthorize } from "../../client/oauth-authorize.tsx";
import { googleOAuth, siteName } from "../config.ts";
import { setNoStore } from "../middleware/auth.ts";
import { User } from "../middleware/user.ts";
import { renderPage } from "../utils/render.tsx";
import {
  type CimdClient,
  CimdError,
  redirectUriAllowed,
  resolveCimdClient,
} from "../lib/oauth/cimd.ts";
import { resolveRegisteredClient } from "../lib/oauth/dcr.ts";
import { DEFAULT_SCOPE } from "../lib/oauth/metadata.ts";
import {
  hasScope,
  OPENID_SCOPE,
  PROFILE_SCOPE,
  readSignInOptions,
  signInScope,
  USERINFO_RESOURCE,
} from "../lib/oauth/oidc.ts";
import {
  type AuthzRequest,
  completeAuthorization,
  issueAuthzRequest,
  OAuthError,
  readAuthzRequest,
} from "../lib/oauth/tokens.ts";
import * as ui from "@remix-kbn/daisyui/components";

const errorPage = (context: RequestContext, message: string): Response =>
  new Response(
    ...(renderErrorArgs(context, message)),
  );

// Small helper so the JSX below reads cleanly.
const renderErrorArgs = (
  context: RequestContext,
  message: string,
): [BodyInit, ResponseInit] => {
  const res = renderPage(
    context,
    <main
      mix={[css({
        marginInline: "auto",
        width: "100%",
        maxWidth: tw.container.md,
        padding: tw.spacing(6),
      })]}
    >
      <div role="alert" mix={[ui.alert({ kind: "error", soft: true })]}>
        <span>{message}</span>
      </div>
    </main>,
  );
  return [res.body!, { status: 400, headers: res.headers }];
};

const isAbsoluteUrl = (value: string): boolean => {
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
};

/** Fallback label on the consent page: the CIMD host, or the raw id. */
const clientDisplayName = (clientId: string): string =>
  isAbsoluteUrl(clientId) ? new URL(clientId).host : clientId;

/**
 * Where the code goes, for the consent page: the origin, or the whole URI for
 * a native app's private-use scheme, whose origin is the opaque "null".
 */
const redirectLabel = (redirectUri: string): string => {
  const { origin } = new URL(redirectUri);
  return origin === "null" ? redirectUri : origin;
};

/** A registered (DCR) client first; anything else must be a CIMD URL. */
const resolveClient = async (clientId: string): Promise<CimdClient> =>
  await resolveRegisteredClient(clientId) ?? await resolveCimdClient(clientId);

const consentPage = (
  context: RequestContext,
  client: CimdClient,
  req: AuthzRequest,
  requestToken: string,
): Response =>
  renderPage(
    context,
    <OAuthAuthorize
      clientName={client.clientName ?? clientDisplayName(req.clientId)}
      signIn={hasScope(req.scope, OPENID_SCOPE)}
      sharesProfile={hasScope(req.scope, PROFILE_SCOPE)}
      resource={req.resource === USERINFO_RESOURCE ? "" : req.resource}
      scope={req.scope}
      requestToken={requestToken}
      minAuthTime={req.minAuthTime ?? 0}
      redirectOrigin={redirectLabel(req.redirectUri)}
      googleEnabled={!!googleOAuth}
      siteName={siteName}
    />,
  );

/**
 * Pick up a request again under the token it was given, instead of making a
 * new one: a request for a fresh sign-in counts from when it was made, so a new
 * one would never be satisfied by the sign-in that just happened at Google.
 */
const resumeAuthorization = async (
  context: RequestContext,
  requestToken: string,
): Promise<Response> => {
  try {
    const req = await readAuthzRequest(requestToken);
    const client = await resolveClient(req.clientId);
    return consentPage(context, client, req, requestToken);
  } catch (error) {
    if (error instanceof OAuthError || error instanceof CimdError) {
      return errorPage(
        context,
        "リクエストの有効期限が切れています。アプリからもう一度サインインしてください",
      );
    }
    throw error;
  }
};

export const oauthAuthorizeAction = async (
  context: RequestContext,
): Promise<Response> => {
  const url = new URL(context.request.url);
  const q = url.searchParams;
  const resume = q.get("resume");
  if (resume) return await resumeAuthorization(context, resume);
  const clientId = q.get("client_id") ?? "";
  const redirectUri = q.get("redirect_uri") ?? "";

  // Client + redirect_uri must be validated before we can safely redirect
  // errors back; failures here render an error page instead.
  if (!clientId) return errorPage(context, "client_id is required");
  let client;
  try {
    client = await resolveClient(clientId);
  } catch (error) {
    const detail = error instanceof CimdError ? error.message : "unknown";
    return errorPage(context, `invalid client_id: ${detail}`);
  }
  if (!redirectUri || !redirectUriAllowed(client, redirectUri)) {
    return errorPage(context, "redirect_uri is not registered for this client");
  }

  // redirect_uri is trusted now — remaining errors go back to the client.
  const redirectError = (error: string, description?: string): Response => {
    const target = new URL(redirectUri);
    target.searchParams.set("error", error);
    if (description) target.searchParams.set("error_description", description);
    const state = q.get("state");
    if (state) target.searchParams.set("state", state);
    return Response.redirect(target.toString(), 302);
  };

  if (q.get("response_type") !== "code") {
    return redirectError("unsupported_response_type");
  }
  const codeChallenge = q.get("code_challenge") ?? "";
  if (!codeChallenge || q.get("code_challenge_method") !== "S256") {
    return redirectError("invalid_request", "PKCE S256 is required");
  }
  const requestedScope = q.get("scope")?.trim() || DEFAULT_SCOPE;
  const signIn = hasScope(requestedScope, OPENID_SCOPE);
  // A plain OpenID Connect sign-in names no resource; its access token is for
  // UserInfo. Everything else has to say what the token is for (RFC 8707).
  const namedResource = q.get("resource") ?? "";
  if (namedResource ? !isAbsoluteUrl(namedResource) : !signIn) {
    return redirectError("invalid_target", "a valid resource is required");
  }
  const options = signIn ? readSignInOptions(q) : {};
  if ("error" in options) {
    return redirectError(options.error, options.description);
  }

  const req: AuthzRequest = {
    clientId,
    redirectUri,
    codeChallenge,
    resource: namedResource || USERINFO_RESOURCE,
    // A resource may have scopes of its own, which are not ours to drop.
    scope: namedResource ? requestedScope : signInScope(requestedScope),
    state: q.get("state") ?? undefined,
    ...options,
  };
  return consentPage(context, client, req, await issueAuthzRequest(req));
};

const approveBody = type({
  request_token: "string>0",
  decision: '"approve" | "deny"',
});

export const oauthApproveAction = async (
  context: UserApiContext,
): Promise<Response> => {
  const { id: userId, authTime } = context.get(User);
  let raw: unknown;
  try {
    raw = await context.request.json();
  } catch {
    return Response.json({ message: "Invalid JSON body" }, { status: 400 });
  }
  const body = approveBody(raw);
  if (body instanceof type.errors) {
    return Response.json({ message: body.summary }, { status: 400 });
  }
  try {
    const result = await completeAuthorization({
      requestToken: body.request_token,
      userId,
      authTime,
      decision: body.decision,
    });
    return setNoStore(Response.json(result));
  } catch (error) {
    if (error instanceof OAuthError) {
      return Response.json({ message: error.description ?? error.error }, {
        status: error.status,
      });
    }
    throw error;
  }
};
