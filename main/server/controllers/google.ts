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
 * POST   /google/transfer — (form) confirm moving a Google account from a
 *                           user who would be left without a way to sign in.
 */

import type { RequestContext } from "@remix-run/fetch-router";

import type { AuthContext, UserApiContext } from "../middlewares.ts";
import { googleOAuth, idpOrigin, siteName } from "../config.ts";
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
import { sessionRepo } from "../repositories.ts";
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
      `<!doctype html><meta charset="utf-8"><title>${
        escapeHtml(siteName)
      }</title>` +
        `<p>Google での${what}に失敗しました: ${
          message.replace(/[<>&]/g, "")
        }</p><p><a href="${back}">戻る</a></p>`,
      { status, headers: { "content-type": "text/html; charset=utf-8" } },
    ),
  );

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Asks before taking a Google account from a user who signs in with nothing
 * else. The token is the only thing that can confirm it, and only once.
 */
const transferPage = (token: string, back: string): Response =>
  setNoStore(
    new Response(
      `<!doctype html><meta charset="utf-8">` +
        `<meta name="viewport" content="width=device-width, initial-scale=1, interactive-widget=resizes-content">` +
        `<title>${escapeHtml(siteName)}</title>` +
        `<h1>Google アカウントを移しますか？</h1>` +
        `<p>この Google アカウントは、別の ${
          escapeHtml(siteName)
        } アカウントで使われています。` +
        `そのアカウントにはパスキーがないため、連携をこのアカウントに移すと、` +
        `そのアカウントには二度とサインインできなくなります。</p>` +
        `<form method="post" action="/google/transfer">` +
        `<input type="hidden" name="token" value="${escapeHtml(token)}">` +
        `<button type="submit">このアカウントに移す</button> ` +
        `<a href="${escapeHtml(back)}">やめる</a></form>`,
      {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "referrer-policy": "no-referrer",
        },
      },
    ),
  );

/** The userId the DPoP session with this thumbprint is signed in as. */
const sessionUserId = async (
  thumbprint: string,
): Promise<string | undefined> => {
  const data = await sessionRepo.entry(thumbprint).get() as
    | [{ userId?: string }, unknown]
    | null;
  return data?.[0]?.userId;
};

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

    async transfer(context: RequestContext): Promise<Response> {
      if (!config) return notFound();
      let token: FormDataEntryValue | null = null;
      try {
        token = (await context.request.formData()).get("token");
      } catch {
        // Not a form: falls through to the missing-token page.
      }
      const transfer = typeof token === "string" && token
        ? await googleAccounts.consumeTransfer(token)
        : null;
      const what = "連携";
      if (!transfer) {
        return errorPage(
          "確認の有効期限が切れています。もう一度お試しください",
          400,
          { back: "/me", what },
        );
      }
      // Only the session that started the link may finish it: not one that
      // has since signed out or into someone else.
      if (await sessionUserId(transfer.thumbprint) !== transfer.userId) {
        return errorPage(
          "サインインの状態が変わりました。もう一度お試しください",
          409,
          { back: transfer.returnTo, what },
        );
      }
      const moved = await googleAccounts.move(
        transfer.userId,
        transfer.sub,
        transfer.fromUserId,
      );
      if (moved !== "linked") {
        return errorPage(
          "この Google アカウントの連携先が変わりました。もう一度お試しください",
          409,
          { back: transfer.returnTo, what },
        );
      }
      return redirectTo(transfer.returnTo);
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
        const userId = state.linkUserId;
        if (await googleAccounts.link(userId, sub) === "linked") {
          return redirectTo(state.returnTo);
        }
        // Signing in to Google proves the user holds that Google account, so
        // it may move here. If its current user still has a passkey it moves
        // at once; if Google is their only way in, moving it locks them out,
        // so ask first.
        const fromUserId = await googleAccounts.ownerOf(sub);
        const inUse = () =>
          errorPage(
            "この Google アカウントは別のアカウントで使われています",
            409,
            { back: state.returnTo, what: "連携" },
          );
        if (!fromUserId || fromUserId === userId) return inUse();
        const passkeys = await credentialRepository.getCredentialsByUserId(
          fromUserId,
        );
        if (passkeys.length > 0) {
          const moved = await googleAccounts.move(userId, sub, fromUserId);
          return moved === "linked" ? redirectTo(state.returnTo) : inUse();
        }
        const token = newState();
        await googleAccounts.saveTransfer(token, {
          userId,
          sub,
          fromUserId,
          thumbprint: state.thumbprint,
          returnTo: state.returnTo,
        });
        return transferPage(token, state.returnTo);
      }

      const userId = await googleAccounts.userIdFor(sub);
      await sessionRepository.update(
        state.thumbprint,
        (current) => ({
          ...current,
          userId,
          authTime: Math.floor(Date.now() / 1000),
        }),
      );
      return redirectTo(state.returnTo);
    },
  };
};

export const googleController = createGoogleController(googleOAuth);
