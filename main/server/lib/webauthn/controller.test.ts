import { assert, assertEquals } from "@std/assert";
import type { RequestContext } from "@remix-run/fetch-router";

import { DpopSession, sessionAuthTime } from "#server/middleware/dpop.ts";
import { recordPasskey } from "./controller.ts";

const context = (path: string, session: DpopSession) =>
  ({
    request: new Request(`http://localhost:3000${path}`, { method: "POST" }),
    get: () => session,
  }) as unknown as RequestContext;

const OLD = 1000;

const session = (userId?: string) => {
  const s = new DpopSession("thumbprint", {});
  if (userId) {
    s.set("userId", userId);
    s.set("authTime", OLD);
  }
  return s;
};

Deno.test("recordPasskey: signing in and signing up record when", () => {
  for (
    const [path, s] of [
      ["/webauthn/authenticate/verify", session()],
      ["/webauthn/authenticate/verify", session("u1")],
      ["/webauthn/register/verify", session()],
    ] as [string, DpopSession][]
  ) {
    recordPasskey(context(path, s), "u1");
    assertEquals(s.get("userId"), "u1");
    assert(sessionAuthTime(s)! > OLD);
  }
});

Deno.test("recordPasskey: adding a passkey is not a new sign-in", () => {
  const s = session("u1");
  recordPasskey(context("/webauthn/register/verify", s), "u1");
  assertEquals(sessionAuthTime(s), OLD);
});
