/**
 * Links between Google accounts and users of this IdP.
 *
 * Stored twice, like passkeys: `google/subject/<sub>` → userId is what a
 * sign-in reads and is authoritative; `user/google/<userId>` → sub is only
 * there so deleting the account can find the link to drop.
 *
 * @module
 */

import type { KvRepo } from "@kbn/kv/types.ts";

import {
  googleAuthStateRepo,
  googleSubjectRepo,
  googleTransferRepo,
  userGoogleRepo,
} from "../repositories.ts";
import type { GoogleAuthState, GoogleTransfer } from "./google.ts";

/** Take a value out of a store, so it can be used once only. */
const consume = async <T>(entry: {
  update(fn: (current: T | null) => T | null): Promise<{ ok: boolean }>;
}): Promise<T | null> => {
  let found: T | null = null;
  const result = await entry.update((current) => {
    found = current;
    return null;
  });
  return result.ok ? found : null;
};

export interface GoogleAccountStores {
  states: KvRepo<GoogleAuthState>;
  transfers: KvRepo<GoogleTransfer>;
  subjects: KvRepo<string>;
  users: KvRepo<string>;
}

export const createGoogleAccounts = (stores: GoogleAccountStores) => ({
  async saveState(state: string, value: GoogleAuthState): Promise<void> {
    const result = await stores.states.entry(state).update(() => value);
    if (!result.ok) throw new Error("Unable to store the sign-in state");
  },

  /**
   * Take the state out, so it can be used once only. `null` when it is
   * unknown, expired, or another request consumed it first.
   */
  async consumeState(state: string): Promise<GoogleAuthState | null> {
    return await consume(stores.states.entry(state));
  },

  async saveTransfer(token: string, value: GoogleTransfer): Promise<void> {
    const result = await stores.transfers.entry(token).update(() => value);
    if (!result.ok) throw new Error("Unable to store the pending link");
  },

  /** Take a pending transfer out, so it can be confirmed once only. */
  async consumeTransfer(token: string): Promise<GoogleTransfer | null> {
    return await consume(stores.transfers.entry(token));
  },

  /** The userId this Google subject signs in to, or `null`. */
  async ownerOf(sub: string): Promise<string | null> {
    return await stores.subjects.entry(sub).get();
  },

  /**
   * The userId linked to this Google subject, linking a new user on the first
   * sign-in. Two first sign-ins racing each other end on the same userId: the
   * CAS lets one write and the other re-reads what it wrote.
   */
  async userIdFor(sub: string): Promise<string> {
    const entry = stores.subjects.entry(sub);
    const existing = await entry.get();
    if (existing) return existing;

    const userId = crypto.randomUUID();
    await entry.update((current) => current ?? userId);
    const stored = await entry.get();
    if (!stored) throw new Error("Unable to link the Google account");
    if (stored === userId) {
      await stores.users.entry(userId).update(() => sub);
    }
    return stored;
  },

  /** The Google subject linked to this user, or `null`. */
  async subjectOf(userId: string): Promise<string | null> {
    return await stores.users.entry(userId).get();
  },

  /**
   * Link a Google account to an existing user. `"in_use"` when that Google
   * account already belongs to someone else — never move it silently, or
   * whoever holds it would lose their account. A different Google account the
   * user had linked before is replaced.
   */
  async link(userId: string, sub: string): Promise<"linked" | "in_use"> {
    const subjectEntry = stores.subjects.entry(sub);
    const owner = await subjectEntry.get();
    if (owner && owner !== userId) return "in_use";

    const previous = await stores.users.entry(userId).get();
    if (previous && previous !== sub) {
      await stores.subjects.entry(previous).update((current) =>
        current === userId ? null : current
      );
    }

    await subjectEntry.update((current) => current ?? userId);
    if (await subjectEntry.get() !== userId) return "in_use";
    await stores.users.entry(userId).update(() => sub);
    return "linked";
  },

  /**
   * Move a Google account from `fromUserId` to `userId`. `"changed"` when it
   * no longer belongs to `fromUserId` (it moved or was unlinked meanwhile), so
   * a stale confirmation never takes it from someone else.
   */
  async move(
    userId: string,
    sub: string,
    fromUserId: string,
  ): Promise<"linked" | "changed"> {
    if (userId === fromUserId) return "changed";
    const subjectEntry = stores.subjects.entry(sub);
    if (await subjectEntry.get() !== fromUserId) return "changed";

    const previous = await stores.users.entry(userId).get();
    if (previous && previous !== sub) {
      await stores.subjects.entry(previous).update((current) =>
        current === userId ? null : current
      );
    }

    // The authoritative side first: from here on it signs in to `userId`.
    await subjectEntry.update((current) =>
      current === fromUserId ? userId : current
    );
    if (await subjectEntry.get() !== userId) return "changed";
    await stores.users.entry(fromUserId).update((current) =>
      current === sub ? null : current
    );
    await stores.users.entry(userId).update(() => sub);
    return "linked";
  },

  /** Drop the user's Google link, if any. Also called when the account is deleted. */
  async unlinkUser(userId: string): Promise<void> {
    const entry = stores.users.entry(userId);
    const sub = await entry.get();
    if (!sub) return;
    // The authoritative side first, so an interrupted unlink can leave only a
    // dangling reverse index, never a Google account that still signs in.
    await stores.subjects.entry(sub).update((current) =>
      current === userId ? null : current
    );
    await entry.update(() => null);
  },
});

export const googleAccounts = createGoogleAccounts({
  states: googleAuthStateRepo,
  transfers: googleTransferRepo,
  subjects: googleSubjectRepo,
  users: userGoogleRepo,
});
