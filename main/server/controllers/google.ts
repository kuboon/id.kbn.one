/**
 * Google sign-in. Mounted only when `GOOGLE_CLIENT_ID` and
 * `GOOGLE_CLIENT_SECRET` are both set; see `lib/google.ts` for the flow.
 *
 * POST   /google/start    — (DPoP) remember the session, return Google's URL.
 * GET    /google/callback — (navigation) finish the sign-in on that session,
 *                           or the link started by `/google/link`.
 * GET    /google          — (signed in) is a Google account linked?
 * POST   /google/link     — (signed in) like start, but links Google to the
 *                           current user instead of signing in.
 * DELETE /google          — (signed in) unlink, unless it is the user's only
 *                           way to sign in.
 */

import type { RequestContext } from "@remix-run/fetch-router";

import type { AuthContext, UserApiContext } from "../middlewares.ts";
import { googleOAuth, idpOrigin } from "../config.ts";
import {
  buildAuthorizationUrl,
  exchangeCode,
  type GoogleOAuthConfig,
  GoogleSignInError,
  newAuthSecrets,
  newState,
  redirectUriFor,
  safeReturnTo,
} from "../lib/google.ts";
import { googleAccounts } from "../lib/google-account.ts";
import { credentialRepository } from "../lib/passkey.ts";
import { sessionRepository } from "../lib/session.ts";
import { AuthRequiredError, setNoStore } from "../middleware/auth.ts";
import { DpopSession } from "../middleware/dpop.ts";
import { User } from "../middleware/user.ts";

const notFound = () => Response.json({ message: "Not Found" }, { status: 404 });

const redirectTo = (returnTo: string): Response =>
  new Response(null, {
    status: 303,
    headers: {
      location: new URL(returnTo, idpOrigin).href,
      "cache-control": "no-store",
    },
  });

const errorPage = (
  message: string,
  status = 400,
  { back = "/", what = "サインイン" } = {},
): Response =>
  setNoStore(
    new Response(
      `<!doctype html><meta charset="utf-8"><title>kbn.one ID</title>` +
        `<p>Google での${what}に失敗しました: ${
          message.replace(/[<>&]/g, "")
        }</p><p><a href="${back}">戻る</a></p>`,
      { status, headers: { "content-type": "text/html; charset=utf-8" } },
    ),
  );

export const createGoogleController = (
  config: GoogleOAuthConfig | undefined,
  deps: { fetch?: typeof fetch } = {},
) => {
  /** Store the state for the callback and return Google's URL. */
  const begin = async (
    thumbprint: string,
    request: Request,
    linkUserId?: string,
  ): Promise<Response> => {
    let body: { return_to?: unknown } = {};
    try {
      body = await request.json();
    } catch {
      // An empty body is fine: it returns to /me.
    }
    const state = newState();
    const { codeVerifier, nonce } = newAuthSecrets();
    await googleAccounts.saveState(state, {
      thumbprint,
      codeVerifier,
      nonce,
      returnTo: safeReturnTo(body?.return_to),
      ...(linkUserId ? { linkUserId } : {}),
    });
    const url = await buildAuthorizationUrl(config!, {
      redirectUri: redirectUriFor(idpOrigin),
      state,
      codeVerifier,
      nonce,
    });
    return setNoStore(Response.json({ url }));
  };

  return {
    async start(context: AuthContext): Promise<Response> {
      if (!config) return notFound();
      if (!context.has(DpopSession)) {
        throw new AuthRequiredError("Invalid DPoP proof");
      }
      return await begin(context.get(DpopSession).thumbprint, context.request);
    },

    async link(context: UserApiContext): Promise<Response> {
      if (!config) return notFound();
      const { id: userId } = context.get(User);
      return await begin(
        context.get(DpopSession).thumbprint,
        context.request,
        userId,
      );
    },

    async status(context: UserApiContext): Promise<Response> {
      if (!config) return notFound();
      const sub = await googleAccounts.subjectOf(context.get(User).id);
      return setNoStore(Response.json({ linked: sub !== null }));
    },

    async unlink(context: UserApiContext): Promise<Response> {
      if (!config) return notFound();
      const { id: userId } = context.get(User);
      const passkeys = await credentialRepository.getCredentialsByUserId(
        userId,
      );
      if (passkeys.length === 0) {
        return Response.json({
          message:
            "パスキーが登録されていないため、Google の連携を解除するとサインインできなくなります。先にパスキーを追加してください。",
        }, { status: 409 });
      }
      await googleAccounts.unlinkUser(userId);
      return setNoStore(Response.json({ linked: false }));
    },

    async callback(context: RequestContext): Promise<Response> {
      if (!config) return notFound();
      const params = new URL(context.request.url).searchParams;
      const stateParam = params.get("state");
      if (!stateParam) return errorPage("state がありません");
      const state = await googleAccounts.consumeState(stateParam);
      if (!state) {
        return errorPage(
          "リクエストの有効期限が切れています。もう一度お試しください",
        );
      }

      // The user backed out on Google's side: just go back where they were.
      if (params.has("error")) {
        return redirectTo(state.returnTo);
      }

      const code = params.get("code");
      if (!code) return errorPage("認可コードがありません");

      let sub: string;
      try {
        sub = await exchangeCode(config, {
          code,
          codeVerifier: state.codeVerifier,
          redirectUri: redirectUriFor(idpOrigin),
          nonce: state.nonce,
        }, deps.fetch);
      } catch (error) {
        if (error instanceof GoogleSignInError) {
          console.warn("Google sign-in failed:", error.message);
          return errorPage(error.message, 502);
        }
        throw error;
      }

      if (state.linkUserId) {
        const result = await googleAccounts.link(state.linkUserId, sub);
        if (result === "in_use") {
          return errorPage(
            "この Google アカウントは別のアカウントで使われています",
            409,
            { back: state.returnTo, what: "連携" },
          );
        }
        return redirectTo(state.returnTo);
      }

      const userId = await googleAccounts.userIdFor(sub);
      await sessionRepository.update(
        state.thumbprint,
        (current) => ({ ...current, userId }),
      );
      return redirectTo(state.returnTo);
    },
  };
};

export const googleController = createGoogleController(googleOAuth);
