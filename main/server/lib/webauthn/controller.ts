/**
 * Webauthn controller — wires the passkey actions to our route map. Requires
 * a verified DPoP session for `updateSession` to persist the userId.
 */

import { createPasskeysActions } from "@kuboon/passkeys/remix";
import type { RequestContext } from "@remix-run/fetch-router";

import { rpID, rpName } from "#server/config.ts";
import { credentialRepository } from "#server/lib/passkey.ts";
import { DpopSession, sessionUserId } from "#server/middleware/dpop.ts";

/** Sign the DPoP session in as `userId`, after a passkey ceremony. */
export const recordPasskey = (
  context: Pick<RequestContext, "get" | "request">,
  userId: string,
): void => {
  const session = context.get(DpopSession);
  if (!session) return;
  // Adding a passkey to the account already signed in proves nothing about
  // who is at the keyboard, so it does not count as signing in again.
  const { pathname } = new URL(context.request.url);
  const addsPasskey = pathname.startsWith("/webauthn/register") &&
    sessionUserId(session) === userId;
  session.set("userId", userId);
  if (!addsPasskey) session.set("authTime", Math.floor(Date.now() / 1000));
};

const actions = createPasskeysActions({
  rpID,
  rpName,
  storage: credentialRepository,
  // The passkey actions take a plain `RequestContext`, so `get` is
  // optional-typed — narrow on the value rather than `has`.
  getUserId: (context) => {
    const session = context.get(DpopSession);
    return session ? sessionUserId(session) : undefined;
  },
  updateSession: recordPasskey,
});

export const webauthnController = { actions };
