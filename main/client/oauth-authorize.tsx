/**
 * OAuth consent page (`/oauth/authorize`) — Remix v3 clientEntry.
 *
 * The server has already validated the request and resolved the client;
 * it passes the display fields plus a signed `requestToken`. This component
 * signs the user in with a passkey (reusing the IdP DPoP flow), shows a
 * consent prompt, and on approval posts to `/oauth/authorize/approve` — then
 * redirects the browser to the URL the server returns (client callback with
 * `code`, or `error=access_denied`).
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

export interface OAuthAuthorizeProps {
  /** The instance\'s product name, for the heading. */
  siteName?: string;
  /** Offer Google sign-in (only when the server has it configured). */
  googleEnabled?: boolean;
  clientName: string;
  resource: string;
  scope: string;
  requestToken: string;
  redirectOrigin: string;
  [key: string]: SerializableValue;
}

const isClientEnv = typeof globalThis !== "undefined" &&
  typeof (globalThis as { document?: unknown }).document !== "undefined";

export const OAuthAuthorize = clientEntry(
  "/oauth-authorize.js#OAuthAuthorize",
  function OAuthAuthorize(handle: Handle<OAuthAuthorizeProps>) {
    const { clientName, resource, scope, requestToken, redirectOrigin } =
      handle.props;
    const googleEnabled = handle.props.googleEnabled === true;
    const siteName = handle.props.siteName ?? "ID";

    let status: { message: string; kind: AlertKind } = {
      message: "セッションを確認しています…",
      kind: "info",
    };
    let phase: "probing" | "needs-login" | "consent" | "working" | "error" =
      "probing";
    let passkeySupport: PasskeySupport | null = null;
    const busy = {
      signin: false,
      register: false,
      google: false,
      decision: false,
    };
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

    const decide = async (decision: "approve" | "deny") => {
      if (!fetchDpop || busy.decision) return;
      busy.decision = true;
      phase = "working";
      setStatus(
        decision === "approve" ? "承認しています…" : "拒否しています…",
      );
      try {
        const r = await fetchDpop("/oauth/authorize/approve", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ request_token: requestToken, decision }),
        });
        if (!r.ok) {
          let message = `処理に失敗しました (HTTP ${r.status})`;
          try {
            const data = await r.json() as { message?: unknown };
            if (typeof data?.message === "string") message = data.message;
          } catch { /* ignore */ }
          throw new Error(message);
        }
        const { redirect } = await r.json() as { redirect: string };
        setStatus("リダイレクトしています…", "success");
        location.replace(redirect);
      } catch (error) {
        busy.decision = false;
        phase = "consent";
        setStatus(
          error instanceof Error ? error.message : "処理に失敗しました",
          "error",
        );
      }
    };

    const afterLogin = () => {
      phase = "consent";
      setStatus("アクセスを許可しますか？");
    };

    const handleError = (error: unknown, fallback: string) => {
      let message = fallback;
      if (error instanceof DOMException && error.name === "AbortError") {
        message = "操作がキャンセルされました。";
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
        afterLogin();
      } catch (error) {
        if (showGuideIfWebAuthnMissing()) passkeySupport = "unsupported";
        handleError(error, "サインインに失敗しました");
      } finally {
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
        handleError(error, "Google でのサインインに失敗しました");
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
        afterLogin();
      } catch (error) {
        if (showGuideIfWebAuthnMissing()) passkeySupport = "unsupported";
        handleError(error, "アカウントの作成に失敗しました");
      } finally {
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
          afterLogin();
        } else {
          phase = "needs-login";
          // Reached by following a link from an MCP client, so an in-app
          // browser that cannot do WebAuthn is a real possibility here too.
          passkeySupport = (await detectPasskeyStatus()).support;
          const notice = passkeySupportNotice(passkeySupport);
          if (notice) setStatus(notice.message, notice.kind);
          else setStatus("続けるにはサインインしてください。");
        }
      } catch (error) {
        phase = "error";
        handleError(error, "セッションの確認に失敗しました");
      }
    };

    if (isClientEnv) void initialize();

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
            <p
              mix={[css({
                fontSize: "var(--text-sm)",
                lineHeight: "var(--text-sm--line-height)",
              })]}
            >
              <span
                mix={[css({
                  fontWeight: "var(--font-weight-semibold)",
                })]}
              >
                {clientName}
              </span>{" "}
              が次のリソースへのアクセスを要求しています:
            </p>
            <ul
              mix={[css({
                fontSize: "var(--text-sm)",
                lineHeight: "var(--text-sm--line-height)",
                color:
                  "color-mix(in oklab, var(--color-base-content) 70%, transparent)",
                listStyleType: "disc",
                paddingLeft: "calc(var(--spacing) * 5)",
              })]}
            >
              <li>リソース: {resource}</li>
              <li>スコープ: {scope}</li>
              <li>戻り先: {redirectOrigin}</li>
            </ul>

            <div
              role="alert"
              mix={[ui.alert({ kind: status.kind, soft: true })]}
            >
              <span>{status.message}</span>
            </div>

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

            {phase === "needs-login" && (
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
                    on("click", () => void signIn()),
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
                      on("click", () => void signInWithGoogle()),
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

            {phase === "consent" && (
              <div
                mix={[css({
                  display: "flex",
                  gap: "calc(var(--spacing) * 2)",
                })]}
              >
                <button
                  type="button"
                  disabled={busy.decision}
                  mix={[
                    css({
                      flex: "1",
                    }),
                    ui.btn({ variant: "primary" }),
                    on("click", () => void decide("approve")),
                  ]}
                >
                  許可
                </button>
                <button
                  type="button"
                  disabled={busy.decision}
                  mix={[
                    css({
                      flex: "1",
                    }),
                    ui.btn({ variant: "ghost" }),
                    on("click", () => void decide("deny")),
                  ]}
                >
                  拒否
                </button>
              </div>
            )}
          </div>
        </div>
      </main>
    );
  },
);
