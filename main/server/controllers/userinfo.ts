/**
 * GET, POST /oauth/userinfo — the OpenID Connect UserInfo endpoint. Takes the
 * access token of a sign-in as a Bearer token (no DPoP) and answers with the
 * claims its scope releases.
 */

import type { RequestContext } from "@remix-run/fetch-router";

import { hasScope, OPENID_SCOPE, userClaims } from "../lib/oauth/oidc.ts";
import { verifyUserInfoToken } from "../lib/oauth/tokens.ts";
import { setNoStore } from "../middleware/auth.ts";

/** RFC 6750 §3: the error goes in `WWW-Authenticate`. */
const bearerError = (status: number, error?: string): Response =>
  setNoStore(
    Response.json(error ? { error } : {}, {
      status,
      headers: {
        "www-authenticate": error ? `Bearer error="${error}"` : "Bearer",
      },
    }),
  );

export const userinfoAction = async (
  context: RequestContext,
): Promise<Response> => {
  const header = context.request.headers.get("authorization") ?? "";
  const token = /^Bearer\s+(\S+)$/i.exec(header.trim())?.[1];
  if (!token) return bearerError(401);
  const access = await verifyUserInfoToken(token);
  if (!access) return bearerError(401, "invalid_token");
  if (!hasScope(access.scope, OPENID_SCOPE)) {
    return bearerError(403, "insufficient_scope");
  }
  return setNoStore(Response.json(await userClaims(access.sub, access.scope)));
};
