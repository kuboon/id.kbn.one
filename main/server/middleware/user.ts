/**
 * User middleware — extracts the signed-in user from the DPoP session and
 * exposes it as a context key. Routes under the `userApi:` group should
 * depend on `User`, not `DpopSession`.
 *
 * Throws `AuthRequiredError` (caught by the root error handler) when no
 * valid DPoP-bound user is present.
 */

import type { Middleware } from "@remix-run/fetch-router";
import { createContextKey } from "@remix-run/fetch-router";

import { AuthRequiredError } from "./auth.ts";
import { DpopSession, sessionAuthTime, sessionUserId } from "./dpop.ts";

/**
 * The signed-in user, as seen by `userApi:` routes. `logout()` clears the
 * userId on the bound DPoP session — userApi handlers never have to import
 * `DpopSession` directly.
 */
export interface User {
  readonly id: string;
  /** When they last signed in (epoch seconds), if recorded. */
  readonly authTime?: number;
  logout(): void;
}

export const User = createContextKey<User>();

type WithUserContextTransform = { key: typeof User; value: User };

export const requireUser: Middleware<WithUserContextTransform> = (
  context,
  next,
) => {
  // `get` is optional-typed here: this middleware runs before its own
  // transform is applied, so the context does not yet carry the DPoP entry.
  const session = context.get(DpopSession);
  if (!session) {
    throw new AuthRequiredError("Invalid DPoP proof");
  }
  const userId = sessionUserId(session);
  if (!userId) throw new AuthRequiredError();
  context.set(User, {
    id: userId,
    authTime: sessionAuthTime(session),
    logout: () => session.unset("userId"),
  });
  return next();
};
