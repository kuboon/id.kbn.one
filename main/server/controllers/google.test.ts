import {
  assert,
  assertEquals,
  assertRejects,
  assertStringIncludes,
  assertThrows,
} from "@std/assert";

import router from "../router.ts";
import type { AuthContext, UserApiContext } from "../middlewares.ts";
import { DpopSession } from "../middleware/dpop.ts";
import { User } from "../middleware/user.ts";
import { credentialRepository } from "../lib/passkey.ts";
import { googleAccounts } from "../lib/google-account.ts";
import { sessionRepository } from "../lib/session.ts";
import {
  exchangeCode,
  GoogleSignInError,
  safeReturnTo,
  verifyIdTokenClaims,
} from "../lib/google.ts";
import { sessionRepo, userGoogleRepo } from "../repositories.ts";
import { createGoogleController } from "./google.ts";

const config = { clientId: "client-123", clientSecret: "secret-456" };

const b64url = (value: unknown) =>
  new TextEncoder().encode(JSON.stringify(value)).toBase64({
    alphabet: "base64url",
    omitPadding: true,
  });

const idToken = (claims: Record<string, unknown>) =>
  `${b64url({ alg: "RS256" })}.${b64url(claims)}.sig`;

const validClaims = (nonce: string, sub = `sub-${crypto.randomUUID()}`) => ({
  iss: "https://accounts.google.com",
  aud: config.clientId,
  sub,
  nonce,
  exp: Math.floor(Date.now() / 1000) + 300,
});

/** A token endpoint that answers with an ID token for whatever nonce it gets. */
const fakeGoogle = (
  claims: (nonce: string) => Record<string, unknown>,
  seen: URLSearchParams[] = [],
): typeof fetch =>
  ((_input: RequestInfo | URL, init?: RequestInit) => {
    const body = new URLSearchParams(String(init?.body));
    seen.push(body);
    return Promise.resolve(Response.json({
      id_token: idToken(claims(nonceFor.get(body.get("code")!)!)),
    }));
  }) as typeof fetch;

// code → nonce, so the fake endpoint can echo the nonce the state holds.
const nonceFor = new Map<string, string>();

/** The userId on the stored DPoP session (its data is `[values, flash]`). */
const sessionUser = async (jkt: string) => {
  const data = await sessionRepo.entry(jkt).get() as
    | [{ userId?: string }, unknown]
    | null;
  return data?.[0]?.userId;
};

const thumbprint = () =>
  crypto.getRandomValues(new Uint8Array(32)).toBase64({
    alphabet: "base64url",
    omitPadding: true,
  });

/** The `auth:` context `/google/start` sees once DPoP has been verified. */
const startContext = (jkt: string, body: unknown): AuthContext =>
  ({
    request: new Request("http://localhost:3000/google/start", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    has: (key: unknown) => key === DpopSession,
    get: (key: unknown) => {
      if (key !== DpopSession) throw new Error("unexpected context key");
      return { thumbprint: jkt };
    },
  }) as unknown as AuthContext;

const callbackContext = (query: Record<string, string>) =>
  ({
    request: new Request(
      `http://localhost:3000/google/callback?${new URLSearchParams(query)}`,
    ),
  }) as unknown as Parameters<
    ReturnType<typeof createGoogleController>["callback"]
  >[0];

/** Run `/google/start` and pull the state + nonce out of Google's URL. */
const start = async (
  controller: ReturnType<typeof createGoogleController>,
  jkt: string,
  returnTo?: string,
) => {
  const res = await controller.start(
    startContext(jkt, { return_to: returnTo }),
  );
  assertEquals(res.status, 200);
  const { url } = await res.json() as { url: string };
  const params = new URL(url).searchParams;
  return {
    url: new URL(url),
    state: params.get("state")!,
    nonce: params.get("nonce")!,
  };
};

Deno.test("google: routes are not mapped without GOOGLE_CLIENT_ID/SECRET", async () => {
  for (
    const req of [
      new Request("http://localhost/google/start", { method: "POST" }),
      new Request("http://localhost/google/callback?state=x&code=y"),
      new Request("http://localhost/google"),
      new Request("http://localhost/google/link", { method: "POST" }),
    ]
  ) {
    const res = await router.fetch(req);
    assertEquals(res.status, 404);
    await res.body?.cancel();
  }
});

Deno.test("google: an unconfigured controller answers 404", async () => {
  const controller = createGoogleController(undefined);
  const res = await controller.start(startContext(thumbprint(), {}));
  assertEquals(res.status, 404);
  await res.body?.cancel();
});

Deno.test("google: start → callback signs the DPoP session in", async () => {
  const seen: URLSearchParams[] = [];
  const sub = `sub-${crypto.randomUUID()}`;
  const controller = createGoogleController(config, {
    fetch: fakeGoogle((nonce) => validClaims(nonce, sub), seen),
  });
  const jkt = thumbprint();

  const { url, state, nonce } = await start(
    controller,
    jkt,
    "/authorize?dpop_jkt=abc",
  );
  assertEquals(
    url.origin + url.pathname,
    "https://accounts.google.com/o/oauth2/v2/auth",
  );
  assertEquals(url.searchParams.get("client_id"), config.clientId);
  assertEquals(url.searchParams.get("scope"), "openid");
  assertEquals(url.searchParams.get("code_challenge_method"), "S256");
  assertEquals(
    url.searchParams.get("redirect_uri"),
    "http://localhost:3000/google/callback",
  );

  nonceFor.set("code-1", nonce);
  const res = await controller.callback(
    callbackContext({ state, code: "code-1" }),
  );
  assertEquals(res.status, 303);
  assertEquals(
    res.headers.get("location"),
    "http://localhost:3000/authorize?dpop_jkt=abc",
  );

  // The token request carried the PKCE verifier and the client secret.
  assertEquals(seen.length, 1);
  assert(seen[0].get("code_verifier"));
  assertEquals(seen[0].get("client_secret"), config.clientSecret);

  const userId = await sessionUser(jkt);
  assert(userId);
  assertEquals(await googleAccounts.userIdFor(sub), userId);
  assertEquals(await userGoogleRepo.entry(userId).get(), sub);

  // The state is single-use.
  const replay = await controller.callback(
    callbackContext({ state, code: "code-1" }),
  );
  assertEquals(replay.status, 400);
  await replay.body?.cancel();

  // A second sign-in with the same Google account lands on the same user.
  const jkt2 = thumbprint();
  const second = await start(controller, jkt2);
  nonceFor.set("code-2", second.nonce);
  const res2 = await controller.callback(
    callbackContext({ state: second.state, code: "code-2" }),
  );
  assertEquals(res2.headers.get("location"), "http://localhost:3000/me");
  assertEquals(await sessionUser(jkt2), userId);

  // Deleting the account drops the link, so the next sign-in is a new user.
  await googleAccounts.unlinkUser(userId);
  assertEquals(await userGoogleRepo.entry(userId).get(), null);
  const fresh = await googleAccounts.userIdFor(sub);
  assert(fresh !== userId);
  await googleAccounts.unlinkUser(fresh);
});

Deno.test("google: a cancelled consent goes back without signing in", async () => {
  const controller = createGoogleController(config, {
    fetch: (() => {
      throw new Error("must not be called");
    }) as typeof fetch,
  });
  const jkt = thumbprint();
  const { state } = await start(controller, jkt, "/me");
  const res = await controller.callback(
    callbackContext({ state, error: "access_denied" }),
  );
  assertEquals(res.status, 303);
  assertEquals(res.headers.get("location"), "http://localhost:3000/me");
  assertEquals(await sessionUser(jkt), undefined);
});

Deno.test("google: a token with the wrong nonce does not sign in", async () => {
  const controller = createGoogleController(config, {
    fetch: fakeGoogle(() => validClaims("someone-elses-nonce")),
  });
  const jkt = thumbprint();
  const { state, nonce } = await start(controller, jkt);
  nonceFor.set("code-3", nonce);
  const res = await controller.callback(
    callbackContext({ state, code: "code-3" }),
  );
  assertEquals(res.status, 502);
  await res.body?.cancel();
  assertEquals(await sessionUser(jkt), undefined);
});

Deno.test("google: ID token claims are checked", () => {
  const nonce = "n";
  const ok = validClaims(nonce, "sub-1");
  assertEquals(
    verifyIdTokenClaims(idToken(ok), { clientId: config.clientId, nonce }),
    "sub-1",
  );
  for (
    const bad of [
      { ...ok, iss: "https://evil.example" },
      { ...ok, aud: "another-client" },
      { ...ok, exp: Math.floor(Date.now() / 1000) - 1 },
      { ...ok, nonce: "other" },
      { ...ok, sub: "" },
    ]
  ) {
    assertThrows(
      () =>
        verifyIdTokenClaims(idToken(bad), { clientId: config.clientId, nonce }),
      GoogleSignInError,
    );
  }
  assertThrows(
    () => verifyIdTokenClaims("not-a-jwt", { clientId: "x", nonce }),
    GoogleSignInError,
  );
});

Deno.test("google: a failed token exchange is a GoogleSignInError", async () => {
  await assertRejects(
    () =>
      exchangeCode(
        config,
        {
          code: "c",
          codeVerifier: "v",
          redirectUri: "http://localhost:3000/google/callback",
          nonce: "n",
        },
        (() =>
          Promise.resolve(
            new Response("nope", { status: 400 }),
          )) as typeof fetch,
      ),
    GoogleSignInError,
  );
});

Deno.test("google: return_to only ever stays on this origin", () => {
  assertEquals(safeReturnTo("/authorize?x=1"), "/authorize?x=1");
  for (
    const bad of [
      undefined,
      42,
      "",
      "https://evil.example/",
      "//evil.example/",
      "/\\evil.example/",
      "/\nfoo",
      "me",
    ]
  ) {
    assertEquals(safeReturnTo(bad), "/me");
  }
});

/** The `userApi:` context: DPoP verified and a signed-in user. */
const userContext = (
  jkt: string,
  userId: string,
  init: RequestInit = {},
): UserApiContext =>
  ({
    request: new Request("http://localhost:3000/google/link", init),
    get: (key: unknown) => {
      if (key === DpopSession) return { thumbprint: jkt };
      if (key === User) return { id: userId, logout: () => {} };
      throw new Error("unexpected context key");
    },
  }) as unknown as UserApiContext;

const linkStart = async (
  controller: ReturnType<typeof createGoogleController>,
  jkt: string,
  userId: string,
) => {
  const res = await controller.link(userContext(jkt, userId, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ return_to: "/me" }),
  }));
  assertEquals(res.status, 200);
  const { url } = await res.json() as { url: string };
  const params = new URL(url).searchParams;
  return { state: params.get("state")!, nonce: params.get("nonce")! };
};

const linked = async (
  controller: ReturnType<typeof createGoogleController>,
  userId: string,
) => {
  const res = await controller.status(userContext(thumbprint(), userId));
  return (await res.json() as { linked: boolean }).linked;
};

Deno.test("google: a passkey user links Google, then signs in with it", async () => {
  const sub = `sub-${crypto.randomUUID()}`;
  const controller = createGoogleController(config, {
    fetch: fakeGoogle((nonce) => validClaims(nonce, sub)),
  });
  const userId = `passkey-user-${crypto.randomUUID()}`;
  const jkt = thumbprint();
  assertEquals(await linked(controller, userId), false);

  const { state, nonce } = await linkStart(controller, jkt, userId);
  nonceFor.set("link-1", nonce);
  const res = await controller.callback(
    callbackContext({ state, code: "link-1" }),
  );
  assertEquals(res.status, 303);
  assertEquals(res.headers.get("location"), "http://localhost:3000/me");
  assertEquals(await linked(controller, userId), true);
  // Linking leaves the session alone: it was already this user's.
  assertEquals(await sessionUser(jkt), undefined);

  // Signing in with that Google account now lands on the passkey user.
  const jkt2 = thumbprint();
  const signIn = await start(controller, jkt2);
  nonceFor.set("link-2", signIn.nonce);
  await (await controller.callback(
    callbackContext({ state: signIn.state, code: "link-2" }),
  )).body?.cancel();
  assertEquals(await sessionUser(jkt2), userId);

  await googleAccounts.unlinkUser(userId);
});

const addPasskey = async (userId: string) => {
  const now = Date.now();
  await credentialRepository.addCredential({
    id: `cred-${crypto.randomUUID()}`,
    userId,
    nickname: "test",
    publicKey: "x",
    counter: 0,
    createdAt: now,
    updatedAt: now,
  });
};

/** Link `sub` to a new passkey user from a signed-in session; the callback. */
const linkAsNewUser = async (sub: string, code: string) => {
  const controller = createGoogleController(config, {
    fetch: fakeGoogle((nonce) => validClaims(nonce, sub)),
  });
  const userId = `passkey-user-${crypto.randomUUID()}`;
  const jkt = thumbprint();
  await sessionRepository.update(jkt, () => ({ userId }));
  const { state, nonce } = await linkStart(controller, jkt, userId);
  nonceFor.set(code, nonce);
  const res = await controller.callback(callbackContext({ state, code }));
  return { controller, userId, jkt, res };
};

/** POST the confirmation page's form. */
const confirmTransfer = (
  controller: ReturnType<typeof createGoogleController>,
  token: string,
) =>
  controller.transfer(
    {
      request: new Request("http://localhost:3000/google/transfer", {
        method: "POST",
        body: new URLSearchParams({ token }),
      }),
    } as unknown as Parameters<typeof controller.transfer>[0],
  );

const transferToken = async (res: Response) => {
  assertEquals(res.status, 200);
  const html = await res.text();
  assertStringIncludes(html, 'action="/google/transfer"');
  return html.match(/name="token" value="([^"]+)"/)![1];
};

Deno.test("google: a Google account moves at once from a user who has a passkey", async () => {
  const sub = `sub-${crypto.randomUUID()}`;
  const owner = await googleAccounts.userIdFor(sub);
  await addPasskey(owner);

  const { controller, userId, res } = await linkAsNewUser(sub, "move-1");
  assertEquals(res.status, 303);
  assertEquals(res.headers.get("location"), "http://localhost:3000/me");
  assertEquals(await googleAccounts.ownerOf(sub), userId);
  assertEquals(await linked(controller, userId), true);
  assertEquals(await linked(controller, owner), false);

  await googleAccounts.unlinkUser(userId);
  await credentialRepository.deleteCredentialsByUserId(owner);
});

Deno.test("google: taking a Google-only user's Google account asks first", async () => {
  const sub = `sub-${crypto.randomUUID()}`;
  const owner = await googleAccounts.userIdFor(sub);

  const { controller, userId, res } = await linkAsNewUser(sub, "move-2");
  const token = await transferToken(res);
  // Nothing has moved until the user confirms.
  assertEquals(await googleAccounts.ownerOf(sub), owner);
  assertEquals(await linked(controller, userId), false);

  const ok = await confirmTransfer(controller, token);
  assertEquals(ok.status, 303);
  assertEquals(ok.headers.get("location"), "http://localhost:3000/me");
  assertEquals(await googleAccounts.ownerOf(sub), userId);
  assertEquals(await linked(controller, userId), true);
  assertEquals(await linked(controller, owner), false);

  // The token confirms once only.
  const again = await confirmTransfer(controller, token);
  assertEquals(again.status, 400);
  await again.body?.cancel();

  await googleAccounts.unlinkUser(userId);
});

Deno.test("google: a confirmation is refused once the session has signed out", async () => {
  const sub = `sub-${crypto.randomUUID()}`;
  const owner = await googleAccounts.userIdFor(sub);

  const { controller, userId, jkt, res } = await linkAsNewUser(sub, "move-3");
  const token = await transferToken(res);
  await sessionRepository.update(jkt, () => null);

  const refused = await confirmTransfer(controller, token);
  assertEquals(refused.status, 409);
  await refused.body?.cancel();
  assertEquals(await googleAccounts.ownerOf(sub), owner);
  assertEquals(await linked(controller, userId), false);

  await googleAccounts.unlinkUser(owner);
});

Deno.test("google: a stale confirmation never takes the account from a new holder", async () => {
  const sub = `sub-${crypto.randomUUID()}`;
  const owner = await googleAccounts.userIdFor(sub);

  const { controller, userId, res } = await linkAsNewUser(sub, "move-4");
  const token = await transferToken(res);
  // Meanwhile the Google account went to someone else.
  const other = `other-${crypto.randomUUID()}`;
  assertEquals(await googleAccounts.move(other, sub, owner), "linked");

  const refused = await confirmTransfer(controller, token);
  assertEquals(refused.status, 409);
  await refused.body?.cancel();
  assertEquals(await googleAccounts.ownerOf(sub), other);
  assertEquals(await linked(controller, userId), false);

  await googleAccounts.unlinkUser(other);
});

Deno.test("google: the transfer route is not mapped without config", async () => {
  const res = await router.fetch(
    new Request("http://localhost/google/transfer", {
      method: "POST",
      body: new URLSearchParams({ token: "x" }),
    }),
  );
  assertEquals(res.status, 404);
  await res.body?.cancel();
});

Deno.test("google: unlinking needs a passkey to fall back on", async () => {
  const sub = `sub-${crypto.randomUUID()}`;
  const controller = createGoogleController(config);
  const userId = await googleAccounts.userIdFor(sub);
  const del = () =>
    controller.unlink(userContext(thumbprint(), userId, { method: "DELETE" }));

  const refused = await del();
  assertEquals(refused.status, 409);
  await refused.body?.cancel();
  assertEquals(await linked(controller, userId), true);

  await addPasskey(userId);
  const ok = await del();
  assertEquals(ok.status, 200);
  await ok.body?.cancel();
  assertEquals(await linked(controller, userId), false);
  // The Google account is free again: signing in with it is a new user.
  assert(await googleAccounts.userIdFor(sub) !== userId);

  await credentialRepository.deleteCredentialsByUserId(userId);
});
