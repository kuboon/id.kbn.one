/**
 * Session-related JSON endpoints under the `auth:` layer.
 *
 * GET /session — returns the user identifier together with RFC 7519 JWTs
 * (`id_token` and `access_token`) bound to the caller's DPoP key. The user's
 * `nickname` rides along both as a plain field (convenient for RP frontends)
 * and as a claim on the signed token (for RPs that want it verified).
 * POST /session/logout — clears the session.
 */

import type { CorsContext } from "../middlewares.ts";

import { idpOrigin } from "../config.ts";
import { signJwt } from "../lib/jwt.ts";
import { AuthRequiredError, setNoStore } from "../middleware/auth.ts";
import {
  DpopSession,
  sessionAuthTime,
  sessionUserId,
} from "../middleware/dpop.ts";
import { getNickname } from "../lib/profile.ts";

const TOKEN_TTL_SECONDS = 3600;

const issueToken = async (
  userId: string,
  thumbprint: string,
  nickname: string | null,
) => {
  const now = Math.floor(Date.now() / 1000);
  const exp = now + TOKEN_TTL_SECONDS;
  const base = {
    sub: userId,
    iss: idpOrigin,
    nbf: now,
    exp,
    cnf: { jkt: thumbprint },
  } as const;
  return await signJwt({
    ...base,
    jti: crypto.randomUUID(),
    // Omit the claim entirely when unset, rather than sending null.
    ...(nickname ? { nickname } : {}),
  });
};

export const sessionAction = async (
  context: CorsContext,
): Promise<Response> => {
  const session = context.has(DpopSession)
    ? context.get(DpopSession)
    : undefined;
  const userId = sessionUserId(session) ?? null;
  if (!userId || !session) {
    return setNoStore(Response.json({ userId: null }));
  }
  const nickname = await getNickname(userId);
  const jws = await issueToken(userId, session.thumbprint, nickname);
  // `authTime`: `/oauth/authorize` reads it to tell whether a client that asked
  // for a fresh sign-in has one.
  return setNoStore(
    Response.json({
      userId,
      jws,
      nickname,
      authTime: sessionAuthTime(session) ?? null,
    }),
  );
};

export const sessionLogoutAction = (context: CorsContext): Response => {
  if (!context.has(DpopSession)) {
    throw new AuthRequiredError("Invalid DPoP proof");
  }
  context.get(DpopSession).unset("userId");
  return setNoStore(Response.json({ success: true }));
};
