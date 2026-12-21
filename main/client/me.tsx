/**
 * /me page — Remix v3 clientEntry component.
 *
 * Replaces the old imperative `me.ts` (which built each list row from a
 * `<template>` element). `<template>` inside a frame fragment trips a
 * `renderToStream` issue, and templates are no longer needed once the page
 * itself is a clientEntry: every dynamic row is rendered from JSX with
 * `account.credentials.map(...)` / `pushManager.state.subscriptions.map(...)`.
 *
 * The component is rendered server-side in a `phase = "loading"` state so
 * the user gets an immediate shell. On the client, `setup` kicks off the
 * DPoP/passkey init + data fetch, then `handle.update()` re-renders into
 * the full account view.
 *
 * Push-related state and operations live in `./lib/push/`; this file owns
 * passkey/account flows and the render tree.
 */

import {
  clientEntry,
  css,
  type Handle,
  on,
  ref,
  type SerializableValue,
} from "@remix-run/component";
import { createClient } from "@kuboon/passkeys";
import { init as initDpop } from "@kuboon/dpop";
import { createConfirmDialog } from "./lib/confirm-dialog.tsx";
import { startGoogleSignIn } from "./lib/google-signin.ts";
import { showGuideIfWebAuthnMissing } from "./lib/passkey-support.ts";
import {
  createPushManager,
  type PushManager,
  pushSummaryText,
} from "./lib/push/mod.ts";
import * as ui from "./ui/styles.ts";

type AlertKind = "info" | "success" | "warning" | "error";

interface User {
  id: string;
}

interface Credential {
  id: string;
  nickname: string;
  createdAt: number;
  updatedAt: number;
}

interface Account {
  user: User;
  credentials: Credential[];
  /**
   * The user's own display name — distinct from `Credential.nickname`, which
   * names one device. Empty when unset; RPs then fall back to the userId.
   */
  nickname: string;
}

export interface MeProps {
  /** Show Google linking (only when the server has Google configured). */
  googleEnabled?: boolean;
  [key: string]: SerializableValue;
}

const CREDENTIAL_INPUT_ID = "rmx-credential-edit-input";
const PUSH_DEVICE_INPUT_ID = "rmx-push-device-edit-input";
const NICKNAME_MAX_LENGTH = 40;

const isClientEnv = typeof globalThis !== "undefined" &&
  typeof (globalThis as { document?: unknown }).document !== "undefined" &&
  typeof (globalThis as { window?: unknown }).window !== "undefined";

const formatDate = (value: number): string => {
  try {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "-" : date.toLocaleString();
  } catch {
    return "-";
  }
};

const extractErrorMessage = async (response: Response): Promise<string> => {
  try {
    const data = await response.clone().json();
    if (
      data && typeof data === "object" &&
      typeof (data as { message?: unknown }).message === "string"
    ) {
      const m = (data as { message: string }).message.trim();
      if (m) return m;
    }
  } catch { /* ignore */ }
  try {
    const text = await response.text();
    if (text.trim()) return text.trim();
  } catch { /* ignore */ }
  return `リクエストがステータス${response.status}で失敗しました`;
};

export const Me = clientEntry(
  "/me.js#Me",
  function Me(handle: Handle<MeProps>) {
    const googleEnabled = handle.props.googleEnabled === true;
    /** Whether a Google account is linked; `null` until loaded / disabled. */
    let googleLinked: boolean | null = null;
    // ---------- State (lives across re-renders via setup-scope closure) ----
    let phase: "loading" | "ready" | "error" = "loading";
    let errorMessage: string | null = null;

    let account: Account | null = null;

    type StatusState = { message: string; kind: AlertKind } | null;
    let status: StatusState = null;
    let statusTimeout: ReturnType<typeof setTimeout> | null = null;

    let credentialEdit: { id: string; original: string } | null = null;
    let pushDeviceEdit: { id: string; original: string } | null = null;
    /**
     * Live handle to the nickname field. The DOM owns the value: the input is
     * seeded once with `defaultValue` and read back from here at save time.
     * Binding `value=` to state instead would register it as a controlled
     * input, and @remix-run/component's reflection microtask would snap each
     * keystroke back to the last rendered prop — the field stops accepting
     * input.
     */
    let nicknameInput: HTMLInputElement | undefined;

    const busy = {
      logout: false,
      deleteAccount: false,
      addPasskey: false,
      saveNickname: false,
      google: false,
    };

    const confirmDialog = createConfirmDialog(() => handle.update());

    let fetchDpop: typeof fetch | null = null;
    let passkeyClient: ReturnType<typeof createClient> | null = null;
    let pushManager: PushManager | null = null;

    // ---------- Helpers ----------
    const setStatus = (
      message: string,
      kind: AlertKind = "info",
      autoHide = false,
    ) => {
      status = { message, kind };
      if (statusTimeout !== null) {
        clearTimeout(statusTimeout);
        statusTimeout = null;
      }
      if (autoHide) {
        statusTimeout = setTimeout(() => {
          status = null;
          statusTimeout = null;
          handle.update();
        }, 4000);
      }
      handle.update();
    };

    const dismissStatus = () => {
      if (statusTimeout !== null) {
        clearTimeout(statusTimeout);
        statusTimeout = null;
      }
      status = null;
      handle.update();
    };

    const getSession = async (): Promise<
      { userId?: string; nickname?: string | null } | null
    > => {
      if (!fetchDpop) return null;
      try {
        const r = await fetchDpop("/session");
        return r.ok
          ? await r.json() as { userId?: string; nickname?: string | null }
          : null;
      } catch {
        return null;
      }
    };

    const fetchAccount = async (): Promise<Account> => {
      if (!fetchDpop) throw new Error("DPoP not initialized");
      const r = await fetchDpop("/credentials");
      if (r.status === 401) throw new Error("サインインが必要です。");
      if (!r.ok) throw new Error(await extractErrorMessage(r));
      const data = await r.json() as {
        userId?: string;
        credentials?: unknown;
      };
      if (!data?.userId) throw new Error("アカウントが見つかりません。");
      // The nickname lives on the session payload; keep whatever we already
      // have so a credentials-only reload doesn't blank the field.
      const nickname = (await getSession())?.nickname ?? account?.nickname ??
        "";
      return {
        user: { id: data.userId },
        credentials: Array.isArray(data.credentials)
          ? data.credentials as Credential[]
          : [],
        nickname,
      };
    };

    const saveNickname = async () => {
      if (!fetchDpop || busy.saveNickname) return;
      const nickname = (nicknameInput?.value ?? account?.nickname ?? "")
        .trim().slice(0, NICKNAME_MAX_LENGTH);
      busy.saveNickname = true;
      handle.update();
      try {
        const r = await fetchDpop("/account", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ nickname }),
        });
        if (!r.ok) throw new Error(await extractErrorMessage(r));
        const data = await r.json() as { nickname?: string | null };
        if (account) account.nickname = data.nickname ?? "";
        // Reflect the server-normalised value (trimmed/truncated) back into
        // the field by writing the node directly — re-rendering can't do it,
        // since a user-edited input ignores later `defaultValue` changes.
        if (nicknameInput) nicknameInput.value = data.nickname ?? "";
        setStatus(
          data.nickname
            ? `ニックネームを「${data.nickname}」に変更しました。`
            : "ニックネームを削除しました。",
          "success",
        );
      } catch (e) {
        setStatus(
          e instanceof Error && e.message
            ? e.message
            : "ニックネームを保存できません。",
          "error",
        );
      } finally {
        busy.saveNickname = false;
        handle.update();
      }
    };

    const reloadAccount = async () => {
      try {
        account = await fetchAccount();
      } catch (e) {
        setStatus(
          e instanceof Error && e.message
            ? e.message
            : "アカウントを更新できません。",
          "error",
        );
      }
      handle.update();
    };

    const renameCredential = async (id: string, raw: string) => {
      if (!fetchDpop) return;
      const nickname = raw.trim();
      if (!nickname) {
        setStatus("パスキーの名前を入力してください。", "error");
        return;
      }
      try {
        const r = await fetchDpop(
          `/credentials/${encodeURIComponent(id)}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ nickname }),
          },
        );
        if (!r.ok) throw new Error(await extractErrorMessage(r));
        const data = await r.json() as { credential?: { nickname?: string } };
        const finalName = data?.credential?.nickname?.trim() || nickname;
        setStatus(
          `パスキーの名前を「${finalName}」に更新しました。`,
          "success",
          true,
        );
        credentialEdit = null;
        await reloadAccount();
      } catch (e) {
        setStatus(
          e instanceof Error && e.message
            ? `名前の更新に失敗しました: ${e.message}`
            : "名前の更新に失敗しました。",
          "error",
        );
      }
      handle.update();
    };

    const deleteCredential = async (id: string) => {
      if (!fetchDpop) return;
      const ok = await confirmDialog.ask(
        "このパスキーを削除しますか？この操作は取り消せません。",
        { confirmLabel: "削除", danger: true },
      );
      if (!ok) return;
      try {
        setStatus("パスキーを削除しています…");
        const r = await fetchDpop(
          `/credentials/${encodeURIComponent(id)}`,
          { method: "DELETE" },
        );
        if (!r.ok) throw new Error(await extractErrorMessage(r));
        setStatus("パスキーを削除しました。", "success", true);
        await reloadAccount();
      } catch (e) {
        setStatus(
          e instanceof Error && e.message
            ? `パスキーの削除に失敗しました: ${e.message}`
            : "パスキーの削除に失敗しました。",
          "error",
        );
      }
    };

    const addPasskey = async () => {
      if (busy.addPasskey || !passkeyClient) return;
      busy.addPasskey = true;
      handle.update();
      try {
        setStatus("セキュリティキーの操作を待機しています…");
        const result = await passkeyClient.register();
        const nickname = (result as { credential?: { nickname?: string } })
          ?.credential?.nickname?.trim();
        setStatus(
          nickname
            ? `パスキー「${nickname}」を追加しました。`
            : "パスキーを追加しました。",
          "success",
        );
        await reloadAccount();
      } catch (e) {
        showGuideIfWebAuthnMissing();
        let message = "パスキーの追加に失敗しました。";
        let kind: AlertKind = "error";
        if (e instanceof DOMException) {
          switch (e.name) {
            case "NotAllowedError":
              message =
                "このデバイスには既にこのアカウントのパスキーがあります。別の認証器を使用するか既存の鍵を削除してください。";
              break;
            case "InvalidStateError":
              message =
                "この認証器は既にこのアカウントに登録されているため要求を拒否しました。";
              break;
            case "AbortError":
              message = "パスキーの設定がキャンセルされました。";
              kind = "info";
              break;
            default:
              if (e.message?.trim()) {
                message = `パスキーの追加に失敗しました: ${e.message}`;
              }
          }
        } else if (e instanceof Error && e.message.trim()) {
          message = `パスキーの設定に失敗しました: ${e.message}`;
        }
        setStatus(message, kind);
      } finally {
        busy.addPasskey = false;
        handle.update();
      }
    };

    const logout = async () => {
      if (busy.logout || !fetchDpop) return;
      busy.logout = true;
      handle.update();
      try {
        const r = await fetchDpop("/session/logout", { method: "POST" });
        if (!r.ok) throw new Error(await extractErrorMessage(r));
        location.href = "/";
      } catch (e) {
        setStatus(
          e instanceof Error && e.message
            ? `サインアウトに失敗しました: ${e.message}`
            : "サインアウトに失敗しました。",
          "error",
        );
        busy.logout = false;
        handle.update();
      }
    };

    const deleteAccount = async () => {
      if (!account || busy.deleteAccount || !fetchDpop) return;
      const ok = await confirmDialog.ask(
        "アカウントを削除するとすべてのパスキーが消えます。この操作は取り消せません。続行しますか？",
        { confirmLabel: "アカウントを削除", danger: true },
      );
      if (!ok) return;
      busy.deleteAccount = true;
      handle.update();
      try {
        const r = await fetchDpop("/account", { method: "DELETE" });
        if (!r.ok) throw new Error(await extractErrorMessage(r));
        location.href = "/";
      } catch (e) {
        setStatus(
          e instanceof Error && e.message
            ? `アカウントの削除に失敗しました: ${e.message}`
            : "アカウントの削除に失敗しました。",
          "error",
        );
        busy.deleteAccount = false;
        handle.update();
      }
    };

    const handlePushSubscribe = () => {
      if (!pushManager) return;
      if (!account) {
        setStatus("通知を設定する前にサインインしてください。", "error");
        return;
      }
      void pushManager.subscribe();
    };

    const handlePushRename = async (id: string, raw: string) => {
      if (!pushManager) return;
      const ok = await pushManager.rename(id, raw);
      if (ok) {
        pushDeviceEdit = null;
        handle.update();
      }
    };

    const loadGoogle = async () => {
      if (!googleEnabled || !fetchDpop) return;
      try {
        const r = await fetchDpop("/google");
        if (r.ok) {
          googleLinked = (await r.json() as { linked?: boolean }).linked ===
            true;
        }
      } catch {
        // Leave the card without a status; linking still works.
      }
    };

    const linkGoogle = async () => {
      if (!fetchDpop || busy.google) return;
      busy.google = true;
      handle.update();
      try {
        setStatus("Google に移動しています…");
        // Same hand-off as sign-in, but `/google/link` attaches the Google
        // account to this user instead of signing in as it.
        await startGoogleSignIn(fetchDpop, "/me", "/google/link");
      } catch (e) {
        setStatus(
          e instanceof Error && e.message
            ? e.message
            : "Google の連携を開始できませんでした。",
          "error",
        );
        busy.google = false;
        handle.update();
      }
    };

    const unlinkGoogle = async () => {
      if (!fetchDpop || busy.google) return;
      const ok = await confirmDialog.ask(
        "Google の連携を解除すると、Google ではサインインできなくなります。続行しますか？",
        { confirmLabel: "解除", danger: true },
      );
      if (!ok) return;
      busy.google = true;
      handle.update();
      try {
        const r = await fetchDpop("/google", { method: "DELETE" });
        if (!r.ok) throw new Error(await extractErrorMessage(r));
        googleLinked = false;
        setStatus("Google の連携を解除しました。", "success");
      } catch (e) {
        setStatus(
          e instanceof Error && e.message
            ? e.message
            : "Google の連携を解除できませんでした。",
          "error",
        );
      } finally {
        busy.google = false;
        handle.update();
      }
    };

    const initialize = async () => {
      try {
        const dp = await initDpop();
        fetchDpop = dp.fetchDpop as unknown as typeof fetch;
        passkeyClient = createClient({
          fetch: fetchDpop as unknown as typeof fetch,
        });
        pushManager = createPushManager({
          fetchDpop,
          isClientEnv,
          setStatus,
          onChange: () => handle.update(),
          confirm: confirmDialog.ask,
        });
        pushManager.init();
        const session = await getSession();
        if (!session?.userId) {
          location.href = "/";
          return;
        }
        account = await fetchAccount();
        await loadGoogle();
        await pushManager.load(true);
        phase = "ready";
      } catch (e) {
        phase = "error";
        errorMessage = e instanceof Error
          ? e.message
          : "アカウント情報を取得できませんでした。";
      }
      handle.update();
    };

    if (isClientEnv) {
      void initialize();
    }

    // ---------- Render ----------
    return () => {
      const push = pushManager?.state ?? null;
      return (
        <main
          mix={[css({
            marginInline: "auto",
            width: "100%",
            maxWidth: "var(--container-3xl)",
            padding: "calc(var(--spacing) * 6)",
            ":where(& > :not(:last-child))": {
              marginBlockStart: "0",
              marginBlockEnd: "calc(var(--spacing) * 10)",
            },
          })]}
        >
          <header
            mix={[css({
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "calc(var(--spacing) * 3)",
            })]}
          >
            <h1
              mix={[css({
                fontSize: "var(--text-2xl)",
                lineHeight: "var(--text-2xl--line-height)",
                fontWeight: "var(--font-weight-bold)",
              })]}
            >
              アカウント
            </h1>
            <button
              type="button"
              disabled={busy.logout}
              mix={[
                ui.btn({ variant: "outline", size: "sm" }),
                on("click", () => {
                  void logout();
                }),
              ]}
            >
              ログアウト
            </button>
          </header>

          <div
            mix={[ui.toastTopEnd]}
            aria-live="polite"
            aria-atomic="true"
          >
            {status && (
              <div
                role="status"
                mix={[
                  ui.alert({ kind: status.kind }),
                  on("click", () => dismissStatus()),
                ]}
              >
                <span>{status.message}</span>
              </div>
            )}
          </div>

          {phase === "loading" && (
            <div
              mix={[css({
                display: "flex",
                justifyContent: "center",
                paddingBlock: "calc(var(--spacing) * 12)",
              })]}
            >
              <span
                mix={[ui.loadingSpinner]}
                aria-label="loading"
              >
              </span>
            </div>
          )}

          {phase === "error" && (
            <div role="alert" mix={[ui.alert({ kind: "error" })]}>
              <span>{errorMessage ?? "エラーが発生しました。"}</span>
            </div>
          )}

          {phase === "ready" && account && push && (
            <section
              mix={[css({
                ":where(& > :not(:last-child))": {
                  marginBlockStart: "0",
                  marginBlockEnd: "calc(var(--spacing) * 10)",
                },
              })]}
            >
              <div
                mix={[
                  css({
                    backgroundColor: "var(--color-base-100)",
                  }),
                  ui.card(),
                ]}
              >
                <div mix={[ui.cardBody]}>
                  <h2 mix={[ui.cardTitle]}>プロフィール情報</h2>
                  {
                    /*
                    daisyUI 5 では form-control / label-text が廃止され、.label は
                    入力欄の中で使う inline-flex になった。フィールドの縦積みは
                    fieldset（display:grid）+ fieldset-legend / fieldset-label で
                    組む。
                  */
                  }
                  <fieldset
                    mix={[
                      css({
                        width: "100%",
                        maxWidth: "var(--container-sm)",
                      }),
                      ui.fieldset,
                    ]}
                  >
                    <legend mix={[ui.fieldsetLegend]}>ユーザーID</legend>
                    <input
                      type="text"
                      name="userId"
                      readonly
                      value={account.user.id}
                      mix={[
                        css({
                          width: "100%",
                          fontFamily: "var(--font-mono)",
                        }),
                        ui.input,
                      ]}
                    />
                  </fieldset>
                  <fieldset
                    mix={[
                      css({
                        width: "100%",
                        maxWidth: "var(--container-sm)",
                      }),
                      ui.fieldset,
                    ]}
                  >
                    <legend mix={[ui.fieldsetLegend]}>ニックネーム</legend>
                    <div
                      mix={[
                        css({
                          width: "100%",
                        }),
                        ui.join,
                      ]}
                    >
                      <input
                        type="text"
                        name="nickname"
                        maxlength={NICKNAME_MAX_LENGTH}
                        placeholder="表示名（未設定）"
                        defaultValue={account.nickname}
                        mix={[
                          css({
                            flex: "1",
                          }),
                          ui.input,
                          ref((node) => {
                            nicknameInput = node as HTMLInputElement;
                          }),
                          on("keydown", (e) => {
                            if (e.key === "Enter" && !e.isComposing) {
                              e.preventDefault();
                              void saveNickname();
                            }
                          }),
                        ]}
                      />
                      <button
                        type="button"
                        disabled={busy.saveNickname}
                        mix={[
                          ui.btn({ variant: "primary" }),
                          on("click", () => {
                            void saveNickname();
                          }),
                        ]}
                      >
                        保存
                      </button>
                    </div>
                    <p mix={[ui.fieldsetLabel]}>
                      連携アプリに渡される表示名です。空にすると削除します。
                    </p>
                  </fieldset>
                </div>
              </div>

              <div
                mix={[
                  css({
                    backgroundColor: "var(--color-base-100)",
                  }),
                  ui.card(),
                ]}
              >
                <div mix={[ui.cardBody]}>
                  <header
                    mix={[css({
                      display: "flex",
                      alignItems: "flex-start",
                      justifyContent: "space-between",
                      gap: "calc(var(--spacing) * 3)",
                    })]}
                  >
                    <div>
                      <h2 mix={[ui.cardTitle]}>パスキー</h2>
                      <p
                        mix={[css({
                          fontSize: "var(--text-sm)",
                          lineHeight: "var(--text-sm--line-height)",
                          color:
                            "color-mix(in oklab, var(--color-base-content) 60%, transparent)",
                        })]}
                      >
                        新しいデバイスを登録したり、不要な鍵を削除できます。
                      </p>
                    </div>
                  </header>
                  <ul
                    mix={[css({
                      marginTop: "calc(var(--spacing) * 3)",
                      ":where(& > :not(:last-child))": {
                        marginBlockStart: "0",
                        marginBlockEnd: "calc(var(--spacing) * 3)",
                      },
                    })]}
                  >
                    {account.credentials.length === 0 && (
                      <li
                        mix={[css({
                          color:
                            "color-mix(in oklab, var(--color-base-content) 60%, transparent)",
                          fontStyle: "italic",
                        })]}
                      >
                        まだパスキーが登録されていません。
                      </li>
                    )}
                    {account.credentials.map((c) => (
                      <li
                        mix={[css({
                          borderRadius: "var(--radius-box)",
                          borderStyle: "solid",
                          borderWidth: "1px",
                          borderColor: "var(--color-base-300)",
                          backgroundColor:
                            "color-mix(in oklab, var(--color-base-200) 40%, transparent)",
                          padding: "calc(var(--spacing) * 4)",
                          ":where(& > :not(:last-child))": {
                            marginBlockStart: "0",
                            marginBlockEnd: "calc(var(--spacing) * 2)",
                          },
                        })]}
                      >
                        <div
                          mix={[css({
                            display: "flex",
                            alignItems: "baseline",
                            gap: "calc(var(--spacing) * 3)",
                          })]}
                        >
                          <strong
                            mix={[css({
                              fontSize: "var(--text-base)",
                              lineHeight: "var(--text-base--line-height)",
                            })]}
                          >
                            {c.nickname?.trim() || "名前のないデバイス"}
                          </strong>
                        </div>
                        <dl
                          mix={[css({
                            display: "grid",
                            gap: "calc(var(--spacing) * 2)",
                            fontSize: "var(--text-sm)",
                            lineHeight: "var(--text-sm--line-height)",
                            "@media (width >= 40rem)": {
                              gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                            },
                          })]}
                        >
                          <div
                            mix={[css({
                              display: "flex",
                              gap: "calc(var(--spacing) * 2)",
                            })]}
                          >
                            <dt
                              mix={[css({
                                color:
                                  "color-mix(in oklab, var(--color-base-content) 60%, transparent)",
                              })]}
                            >
                              登録日
                            </dt>
                            <dd
                              mix={[css({
                                fontWeight: "var(--font-weight-medium)",
                              })]}
                            >
                              {formatDate(c.createdAt)}
                            </dd>
                          </div>
                          <div
                            mix={[css({
                              display: "flex",
                              gap: "calc(var(--spacing) * 2)",
                            })]}
                          >
                            <dt
                              mix={[css({
                                color:
                                  "color-mix(in oklab, var(--color-base-content) 60%, transparent)",
                              })]}
                            >
                              最終使用日
                            </dt>
                            <dd
                              mix={[css({
                                fontWeight: "var(--font-weight-medium)",
                              })]}
                            >
                              {c.updatedAt ? formatDate(c.updatedAt) : "-"}
                            </dd>
                          </div>
                        </dl>
                        <div
                          mix={[css({
                            display: "flex",
                            gap: "calc(var(--spacing) * 2)",
                          })]}
                        >
                          <button
                            type="button"
                            mix={[
                              ui.btn({ variant: "ghost", size: "xs" }),
                              on("click", () => {
                                credentialEdit = {
                                  id: c.id,
                                  original: c.nickname?.trim() ?? "",
                                };
                                handle.update();
                              }),
                            ]}
                          >
                            変更
                          </button>
                          <button
                            type="button"
                            mix={[
                              css({
                                color: "var(--color-error)",
                              }),
                              ui.btn({ variant: "ghost", size: "xs" }),
                              on("click", () => {
                                void deleteCredential(c.id);
                              }),
                            ]}
                          >
                            削除
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    disabled={busy.addPasskey}
                    mix={[
                      ui.btn({ variant: "primary", size: "sm" }),
                      on("click", () => {
                        void addPasskey();
                      }),
                    ]}
                  >
                    別の鍵を追加
                  </button>
                </div>
              </div>

              {googleEnabled && (
                <div
                  mix={[
                    css({
                      backgroundColor: "var(--color-base-100)",
                    }),
                    ui.card(),
                  ]}
                >
                  <div mix={[ui.cardBody]}>
                    <header>
                      <h2 mix={[ui.cardTitle]}>Google</h2>
                      <p
                        mix={[css({
                          fontSize: "var(--text-sm)",
                          lineHeight: "var(--text-sm--line-height)",
                          color:
                            "color-mix(in oklab, var(--color-base-content) 60%, transparent)",
                        })]}
                      >
                        {googleLinked
                          ? "Google アカウントでもサインインできます。"
                          : "Google アカウントを連携すると、Google でもこのアカウントにサインインできます。"}
                      </p>
                    </header>
                    {googleLinked
                      ? (
                        <button
                          type="button"
                          disabled={busy.google}
                          mix={[
                            css({
                              color: "var(--color-error)",
                              alignSelf: "flex-start",
                            }),
                            ui.btn({ variant: "ghost", size: "sm" }),
                            on("click", () => {
                              void unlinkGoogle();
                            }),
                          ]}
                        >
                          連携を解除
                        </button>
                      )
                      : (
                        <button
                          type="button"
                          disabled={busy.google || googleLinked === null}
                          mix={[
                            css({
                              alignSelf: "flex-start",
                            }),
                            ui.btn({ variant: "primary", size: "sm" }),
                            on("click", () => {
                              void linkGoogle();
                            }),
                          ]}
                        >
                          Google を連携
                        </button>
                      )}
                  </div>
                </div>
              )}

              <div
                mix={[
                  css({
                    backgroundColor: "var(--color-base-100)",
                  }),
                  ui.card(),
                ]}
              >
                <div mix={[ui.cardBody]}>
                  <header
                    mix={[css({
                      display: "flex",
                      alignItems: "flex-start",
                      justifyContent: "space-between",
                      gap: "calc(var(--spacing) * 3)",
                    })]}
                  >
                    <div>
                      <h2 mix={[ui.cardTitle]}>通知</h2>
                      <p
                        mix={[css({
                          fontSize: "var(--text-sm)",
                          lineHeight: "var(--text-sm--line-height)",
                          color:
                            "color-mix(in oklab, var(--color-base-content) 60%, transparent)",
                        })]}
                      >
                        {pushSummaryText({
                          support: push.support,
                          permission: push.permission,
                          hasSubscription: push.currentId != null,
                        })}
                      </p>
                    </div>
                  </header>
                  <ul
                    mix={[css({
                      marginTop: "calc(var(--spacing) * 3)",
                      ":where(& > :not(:last-child))": {
                        marginBlockStart: "0",
                        marginBlockEnd: "calc(var(--spacing) * 3)",
                      },
                    })]}
                  >
                    {push.subscriptions.length === 0 && (
                      <li
                        mix={[css({
                          color:
                            "color-mix(in oklab, var(--color-base-content) 60%, transparent)",
                          fontStyle: "italic",
                        })]}
                      >
                        まだ通知を受け取るデバイスが登録されていません。
                      </li>
                    )}
                    {push.subscriptions.map((s) => (
                      <li
                        mix={[css({
                          borderRadius: "var(--radius-box)",
                          borderStyle: "solid",
                          borderWidth: "1px",
                          borderColor: "var(--color-base-300)",
                          backgroundColor:
                            "color-mix(in oklab, var(--color-base-200) 40%, transparent)",
                          padding: "calc(var(--spacing) * 4)",
                          ":where(& > :not(:last-child))": {
                            marginBlockStart: "0",
                            marginBlockEnd: "calc(var(--spacing) * 2)",
                          },
                        })]}
                      >
                        <div
                          mix={[css({
                            display: "flex",
                            alignItems: "baseline",
                            gap: "calc(var(--spacing) * 3)",
                          })]}
                        >
                          <strong
                            mix={[css({
                              fontSize: "var(--text-base)",
                              lineHeight: "var(--text-base--line-height)",
                            })]}
                          >
                            {s.metadata?.deviceName?.trim() ||
                              "登録済みデバイス"}
                          </strong>
                          {push.currentId === s.id && (
                            <span
                              mix={[ui.badge({ color: "success", size: "sm" })]}
                            >
                              このデバイス
                            </span>
                          )}
                        </div>
                        <dl
                          mix={[css({
                            display: "grid",
                            gap: "calc(var(--spacing) * 2)",
                            fontSize: "var(--text-sm)",
                            lineHeight: "var(--text-sm--line-height)",
                            "@media (width >= 40rem)": {
                              gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                            },
                            marginTop: "calc(var(--spacing) * 1)",
                          })]}
                        >
                          <div
                            mix={[css({
                              display: "flex",
                              gap: "calc(var(--spacing) * 2)",
                            })]}
                          >
                            <dt
                              mix={[css({
                                color:
                                  "color-mix(in oklab, var(--color-base-content) 60%, transparent)",
                              })]}
                            >
                              更新日
                            </dt>
                            <dd
                              mix={[css({
                                fontWeight: "var(--font-weight-medium)",
                              })]}
                            >
                              {formatDate(s.updatedAt)}
                            </dd>
                          </div>
                          <div
                            mix={[css({
                              display: "flex",
                              gap: "calc(var(--spacing) * 2)",
                            })]}
                          >
                            <dt
                              mix={[css({
                                color:
                                  "color-mix(in oklab, var(--color-base-content) 60%, transparent)",
                              })]}
                            >
                              最終通知
                            </dt>
                            <dd
                              mix={[css({
                                fontWeight: "var(--font-weight-medium)",
                              })]}
                            >
                              {s.metadata?.lastSuccessfulSendAt
                                ? formatDate(s.metadata.lastSuccessfulSendAt)
                                : "-"}
                            </dd>
                          </div>
                          {s.metadata?.lastError && (
                            <div
                              mix={[css({
                                display: "flex",
                                gap: "calc(var(--spacing) * 2)",
                                "@media (width >= 40rem)": {
                                  gridColumn: "span 2 / span 2",
                                },
                              })]}
                            >
                              <dt
                                mix={[css({
                                  color:
                                    "color-mix(in oklab, var(--color-base-content) 60%, transparent)",
                                })]}
                              >
                                状態
                              </dt>
                              <dd
                                mix={[css({
                                  fontWeight: "var(--font-weight-medium)",
                                })]}
                              >
                                {s.metadata.lastError}
                                {s.metadata.lastErrorAt
                                  ? ` (${formatDate(s.metadata.lastErrorAt)})`
                                  : ""}
                              </dd>
                            </div>
                          )}
                        </dl>
                        <div
                          mix={[css({
                            display: "flex",
                            gap: "calc(var(--spacing) * 2)",
                            marginTop: "calc(var(--spacing) * 2)",
                          })]}
                        >
                          <button
                            type="button"
                            mix={[
                              ui.btn({ variant: "ghost", size: "xs" }),
                              on("click", () => {
                                pushDeviceEdit = {
                                  id: s.id,
                                  original: s.metadata?.deviceName?.trim() ??
                                    "",
                                };
                                handle.update();
                              }),
                            ]}
                          >
                            名前を変更
                          </button>
                          <button
                            type="button"
                            mix={[
                              ui.btn({ variant: "ghost", size: "xs" }),
                              on("click", () => {
                                void pushManager?.test(s.id);
                              }),
                            ]}
                          >
                            テスト通知
                          </button>
                          <button
                            type="button"
                            mix={[
                              css({
                                color: "var(--color-error)",
                              }),
                              ui.btn({ variant: "ghost", size: "xs" }),
                              on("click", () => {
                                void pushManager?.remove(s.id);
                              }),
                            ]}
                          >
                            解除
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                  {!push.supported && (
                    <p
                      mix={[css({
                        fontSize: "var(--text-sm)",
                        lineHeight: "var(--text-sm--line-height)",
                        color:
                          "color-mix(in oklab, var(--color-base-content) 60%, transparent)",
                        fontStyle: "italic",
                        marginTop: "calc(var(--spacing) * 3)",
                      })]}
                    >
                      このブラウザーは Web Push に対応していません。
                    </p>
                  )}
                  <button
                    type="button"
                    disabled={!push.supported || push.loading}
                    mix={[
                      ui.btn({ variant: "primary", size: "sm" }),
                      on("click", () => handlePushSubscribe()),
                    ]}
                  >
                    {push.support !== "ready"
                      ? "通知を受け取る手順を見る"
                      : push.currentId && push.permission === "granted"
                      ? "このデバイスを更新"
                      : "このデバイスへの通知を登録"}
                  </button>
                </div>
              </div>

              <div
                mix={[
                  css({
                    backgroundColor: "var(--color-base-100)",
                  }),
                  ui.card(),
                ]}
              >
                <div mix={[ui.cardBody]}>
                  <button
                    type="button"
                    disabled={busy.deleteAccount}
                    mix={[
                      ui.btn({ variant: "error", block: true }),
                      on("click", () => {
                        void deleteAccount();
                      }),
                    ]}
                  >
                    アカウントを削除
                  </button>
                </div>
              </div>
            </section>
          )}

          {credentialEdit && (
            <div data-open mix={[ui.modal]} role="dialog" aria-modal="true">
              <div
                mix={[
                  css({
                    ":where(& > :not(:last-child))": {
                      marginBlockStart: "0",
                      marginBlockEnd: "calc(var(--spacing) * 4)",
                    },
                  }),
                  ui.modalBox,
                ]}
              >
                <h2
                  mix={[css({
                    fontSize: "var(--text-lg)",
                    lineHeight: "var(--text-lg--line-height)",
                    fontWeight: "var(--font-weight-semibold)",
                  })]}
                >
                  パスキーの名前を変更
                </h2>
                <label
                  mix={[css({
                    width: "100%",
                  })]}
                >
                  <div mix={[ui.label]}>
                    <span>表示名</span>
                  </div>
                  <input
                    id={CREDENTIAL_INPUT_ID}
                    type="text"
                    placeholder="名前のないデバイス"
                    autocomplete="off"
                    required
                    value={credentialEdit.original}
                    mix={[ui.input]}
                  />
                </label>
                <div mix={[ui.modalAction]}>
                  <button
                    type="button"
                    mix={[
                      ui.btn({ variant: "ghost" }),
                      on("click", () => {
                        credentialEdit = null;
                        handle.update();
                      }),
                    ]}
                  >
                    キャンセル
                  </button>
                  <button
                    type="button"
                    mix={[
                      ui.btn({ variant: "primary" }),
                      on("click", () => {
                        if (!credentialEdit) {
                          return;
                        }
                        const input = document.getElementById(
                          CREDENTIAL_INPUT_ID,
                        ) as HTMLInputElement | null;
                        if (input) {
                          void renameCredential(credentialEdit.id, input.value);
                        }
                      }),
                    ]}
                  >
                    保存
                  </button>
                </div>
              </div>
              <div
                mix={[
                  ui.modalBackdrop,
                  on("click", () => {
                    credentialEdit = null;
                    handle.update();
                  }),
                ]}
              />
            </div>
          )}

          {pushDeviceEdit && (
            <div data-open mix={[ui.modal]} role="dialog" aria-modal="true">
              <div
                mix={[
                  css({
                    ":where(& > :not(:last-child))": {
                      marginBlockStart: "0",
                      marginBlockEnd: "calc(var(--spacing) * 4)",
                    },
                  }),
                  ui.modalBox,
                ]}
              >
                <h2
                  mix={[css({
                    fontSize: "var(--text-lg)",
                    lineHeight: "var(--text-lg--line-height)",
                    fontWeight: "var(--font-weight-semibold)",
                  })]}
                >
                  通知デバイスの名前を変更
                </h2>
                <label
                  mix={[css({
                    width: "100%",
                  })]}
                >
                  <div mix={[ui.label]}>
                    <span>表示名</span>
                  </div>
                  <input
                    id={PUSH_DEVICE_INPUT_ID}
                    type="text"
                    placeholder="登録済みデバイス"
                    autocomplete="off"
                    required
                    value={pushDeviceEdit.original}
                    mix={[ui.input]}
                  />
                </label>
                <div mix={[ui.modalAction]}>
                  <button
                    type="button"
                    mix={[
                      ui.btn({ variant: "ghost" }),
                      on("click", () => {
                        pushDeviceEdit = null;
                        handle.update();
                      }),
                    ]}
                  >
                    キャンセル
                  </button>
                  <button
                    type="button"
                    mix={[
                      ui.btn({ variant: "primary" }),
                      on("click", () => {
                        if (!pushDeviceEdit) {
                          return;
                        }
                        const input = document.getElementById(
                          PUSH_DEVICE_INPUT_ID,
                        ) as HTMLInputElement | null;
                        if (input) {
                          void handlePushRename(pushDeviceEdit.id, input.value);
                        }
                      }),
                    ]}
                  >
                    保存
                  </button>
                </div>
              </div>
              <div
                mix={[
                  ui.modalBackdrop,
                  on("click", () => {
                    pushDeviceEdit = null;
                    handle.update();
                  }),
                ]}
              />
            </div>
          )}

          {confirmDialog.view()}
        </main>
      );
    };
  },
);
