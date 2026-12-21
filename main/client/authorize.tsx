/**
 * IdP authorize landing (`/authorize`) — Remix v3 clientEntry component.
 *
 * The server validates `dpop_jkt` + `redirect_uri` on the URL and passes
 * the validated values as props, so the component can drive the IdP probe
 * / passkey / bind / redirect flow without re-parsing the URL on the
 * client.
 */

import {
  clientEntry,
  css,
  type Handle,
  on,
  type SerializableValue,
} from "@remix-run/component";
import { createClient } from "@kuboon/passkeys";
import { init as initDpop } from "@kuboon/dpop";

import {
  detectPasskeyStatus,
  isPasskeyBlocked,
  type PasskeySupport,
  passkeySupportNotice,
  showGuideIfWebAuthnMissing,
  showPasskeyGuide,
} from "./lib/passkey-support.ts";
import { startGoogleSignIn } from "./lib/google-signin.ts";
import * as ui from "./ui/styles.ts";

type AlertKind = "info" | "success" | "warning" | "error";

export interface AuthorizeProps {
  /** The instance\'s product name, for the heading. */
  siteName?: string;
  /** Offer Google sign-in (only when the server has it configured). */
  googleEnabled?: boolean;
  dpopJkt: string;
  redirectUri: string;
  rpOrigin: string;
  [key: string]: SerializableValue;
}

const isClientEnv = typeof globalThis !== "undefined" &&
  typeof (globalThis as { document?: unknown }).document !== "undefined" &&
  typeof (globalThis as { window?: unknown }).window !== "undefined";

export const Authorize = clientEntry(
  "/authorize.js#Authorize",
  function Authorize(handle: Handle<AuthorizeProps>) {
    const { dpopJkt, redirectUri, rpOrigin } = handle.props;
    const googleEnabled = handle.props.googleEnabled === true;
    const siteName = handle.props.siteName ?? "ID";

    let status: { message: string; kind: AlertKind } = {
      message: "セッションを確認しています…",
      kind: "info",
    };
    let phase: "probing" | "needs-action" | "redirecting" | "error" = "probing";
    let passkeySupport: PasskeySupport | null = null;
    const busy = { signin: false, register: false, google: false };
    let registerMode = false;
    const REGISTER_INPUT_ID = "register-nickname";
    // New accounts get a server-generated UUID as userId; the nickname is
    // only a label, saved after the passkey is registered.
    const saveNickname = async (nickname: string) => {
      try {
        await fetchDpop?.("/account", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ nickname }),
        });
      } catch {
        // The account exists; the nickname can be set later on /me.
      }
    };
    let fetchDpop: typeof fetch | null = null;
    let passkeyClient: ReturnType<typeof createClient> | null = null;

    const setStatus = (message: string, kind: AlertKind = "info") => {
      status = { message, kind };
      handle.update();
    };

    const getSession = async (): Promise<{ userId?: string | null } | null> => {
      if (!fetchDpop) return null;
      try {
        const r = await fetchDpop("/session");
        return r.ok ? await r.json() as { userId?: string | null } : null;
      } catch {
        return null;
      }
    };

    const bindAndRedirect = async () => {
      if (!fetchDpop) throw new Error("DPoP not initialized");
      setStatus("セッションを連携しています…");
      const r = await fetchDpop("/bind_session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dpop_jkt: dpopJkt }),
      });
      if (!r.ok) {
        let message = `セッションの連携に失敗しました (HTTP ${r.status})`;
        try {
          const data = await r.json() as { message?: unknown };
          if (
            data && typeof data === "object" &&
            typeof data.message === "string"
          ) {
            message = data.message;
          }
        } catch { /* ignore */ }
        throw new Error(message);
      }
      phase = "redirecting";
      setStatus("リダイレクトしています…", "success");
      location.replace(redirectUri);
    };

    const handleSigninError = (error: unknown, fallback: string) => {
      let message = fallback;
      if (error instanceof DOMException) {
        if (error.name === "AbortError") {
          message = "サインインがキャンセルされました。";
        } else if (error.message) {
          message = `${fallback}: ${error.message}`;
        }
      } else if (error instanceof Error && error.message) {
        message = `${fallback}: ${error.message}`;
      }
      setStatus(message, "error");
    };

    const signIn = async () => {
      if (busy.signin || busy.register || !passkeyClient) return;
      if (isPasskeyBlocked(passkeySupport)) {
        showPasskeyGuide();
        return;
      }
      busy.signin = true;
      handle.update();
      try {
        setStatus("パスキーの操作を待機しています…");
        await passkeyClient.authenticate();
        await bindAndRedirect();
      } catch (error) {
        if (showGuideIfWebAuthnMissing()) passkeySupport = "unsupported";
        handleSigninError(error, "サインインに失敗しました");
        busy.signin = false;
        handle.update();
      }
    };

    const signInWithGoogle = async () => {
      if (busy.signin || busy.register || busy.google || !fetchDpop) return;
      busy.google = true;
      handle.update();
      try {
        setStatus("Google に移動しています…");
        await startGoogleSignIn(fetchDpop, location.pathname + location.search);
      } catch (error) {
        handleSigninError(error, "Google でのサインインに失敗しました");
        busy.google = false;
        handle.update();
      }
    };

    const createAccount = async (rawNickname: string) => {
      if (busy.signin || busy.register || !passkeyClient) return;
      if (isPasskeyBlocked(passkeySupport)) {
        showPasskeyGuide();
        return;
      }
      const nickname = rawNickname.trim().slice(0, 64);
      busy.register = true;
      handle.update();
      try {
        setStatus("セキュリティキーの操作を待機しています…");
        await passkeyClient.register({ displayName: nickname || undefined });
        if (nickname) await saveNickname(nickname);
        await bindAndRedirect();
      } catch (error) {
        if (showGuideIfWebAuthnMissing()) passkeySupport = "unsupported";
        handleSigninError(error, "アカウントの作成に失敗しました");
        busy.register = false;
        handle.update();
      }
    };

    const initialize = async () => {
      try {
        const dp = await initDpop();
        fetchDpop = dp.fetchDpop as unknown as typeof fetch;
        passkeyClient = createClient({ fetch: fetchDpop });

        const session = await getSession();
        if (session?.userId) {
          await bindAndRedirect();
          return;
        }
        phase = "needs-action";
        // Users reach this page by following a link from an RP, so they often
        // land here inside an in-app browser that cannot do WebAuthn at all.
        passkeySupport = (await detectPasskeyStatus()).support;
        const notice = passkeySupportNotice(passkeySupport);
        if (notice) setStatus(notice.message, notice.kind);
        else setStatus("サインインしてください。");
      } catch (error) {
        phase = "error";
        handleSigninError(error, "セッションの確認に失敗しました");
      }
    };

    if (isClientEnv) {
      void initialize();
    }

    return () => (
      <main
        mix={[css({
          marginInline: "auto",
          width: "100%",
          maxWidth: "var(--container-md)",
          padding: "calc(var(--spacing) * 6)",
          ":where(& > :not(:last-child))": {
            marginBlockStart: "0",
            marginBlockEnd: "calc(var(--spacing) * 6)",
          },
        })]}
      >
        <header
          mix={[css({
            textAlign: "center",
          })]}
        >
          <h1
            mix={[css({
              fontSize: "var(--text-2xl)",
              lineHeight: "var(--text-2xl--line-height)",
              fontWeight: "var(--font-weight-bold)",
            })]}
          >
            {siteName}
          </h1>
        </header>

        <div
          mix={[
            css({
              backgroundColor: "var(--color-base-100)",
            }),
            ui.card({ border: true }),
          ]}
        >
          <div
            mix={[
              css({
                gap: "calc(var(--spacing) * 3)",
              }),
              ui.cardBody,
            ]}
          >
            <div
              role="alert"
              mix={[ui.alert({ kind: status.kind, soft: true })]}
            >
              <span>{status.message}</span>
            </div>

            {rpOrigin && (
              <p
                mix={[css({
                  fontSize: "var(--text-sm)",
                  lineHeight: "var(--text-sm--line-height)",
                  color:
                    "color-mix(in oklab, var(--color-base-content) 70%, transparent)",
                })]}
              >
                {rpOrigin} からのサインインリクエストです。
              </p>
            )}

            {isPasskeyBlocked(passkeySupport) && (
              <button
                type="button"
                mix={[
                  ui.btn({ variant: "ghost", size: "sm", block: true }),
                  on("click", () => {
                    showPasskeyGuide();
                  }),
                ]}
              >
                パスキーを使う手順を見る
              </button>
            )}

            {phase === "needs-action" && (
              <div
                mix={[css({
                  display: "flex",
                  flexDirection: "column",
                  gap: "calc(var(--spacing) * 2)",
                })]}
              >
                <button
                  type="button"
                  disabled={busy.signin || busy.register || busy.google}
                  mix={[
                    ui.btn({ variant: "primary", block: true }),
                    on("click", () => {
                      void signIn();
                    }),
                  ]}
                >
                  パスキーでサインイン
                </button>
                {googleEnabled && (
                  <button
                    type="button"
                    disabled={busy.signin || busy.register || busy.google}
                    mix={[
                      ui.btn({ variant: "outline", block: true }),
                      on("click", () => {
                        void signInWithGoogle();
                      }),
                    ]}
                  >
                    Google でサインイン
                  </button>
                )}
                {!registerMode
                  ? (
                    <button
                      type="button"
                      disabled={busy.signin || busy.register || busy.google}
                      mix={[
                        ui.btn({ variant: "outline", block: true }),
                        on("click", () => {
                          registerMode = true;
                          handle.update();
                        }),
                      ]}
                    >
                      アカウントを作成
                    </button>
                  )
                  : (
                    <div
                      mix={[css({
                        display: "flex",
                        flexDirection: "column",
                        gap: "calc(var(--spacing) * 2)",
                      })]}
                    >
                      <input
                        id={REGISTER_INPUT_ID}
                        type="text"
                        placeholder="ニックネーム（任意）"
                        autocomplete="nickname"
                        mix={[
                          css({
                            width: "100%",
                          }),
                          ui.input,
                        ]}
                        disabled={busy.register}
                      />
                      <div
                        mix={[css({
                          display: "flex",
                          gap: "calc(var(--spacing) * 2)",
                        })]}
                      >
                        <button
                          type="button"
                          disabled={busy.signin || busy.register || busy.google}
                          mix={[
                            css({
                              flex: "1",
                            }),
                            ui.btn({ variant: "primary" }),
                            on("click", () => {
                              const input = document.getElementById(
                                REGISTER_INPUT_ID,
                              ) as HTMLInputElement | null;
                              void createAccount(input?.value ?? "");
                            }),
                          ]}
                        >
                          登録
                        </button>
                        <button
                          type="button"
                          disabled={busy.register}
                          mix={[
                            css({
                              flex: "1",
                            }),
                            ui.btn({ variant: "ghost" }),
                            on("click", () => {
                              registerMode = false;
                              handle.update();
                            }),
                          ]}
                        >
                          キャンセル
                        </button>
                      </div>
                    </div>
                  )}
              </div>
            )}
          </div>
        </div>
      </main>
    );
  },
);
