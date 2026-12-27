/**
 * OpenID Connect sign-in, end to end through the router: register a client,
 * authorize, approve as a signed-in user, redeem the code, read UserInfo.
 */

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { init, InMemoryKeyRepository } from "@kuboon/dpop";
import { createLocalJWKSet, decodeJwt, jwtVerify } from "jose";

import router from "../router.ts";
import { idpOrigin } from "../config.ts";
import { s256Challenge } from "../lib/oauth/pkce.ts";
import { setNickname } from "../lib/profile.ts";
import { sessionRepository } from "../lib/session.ts";

const VERIFIER = "abcdefghijklmnopqrstuvwxyz0123456789-._~ABCD";
const REDIRECT = "https://app.example.com/callback";

const send = (path: string, init?: RequestInit) =>
  router.fetch(new Request(`${idpOrigin}${path}`, init));

const now = () => Math.floor(Date.now() / 1000);

interface Registration {
  client_id: string;
  client_secret?: string;
  client_secret_expires_at?: number;
  token_endpoint_auth_method: string;
}

const register = async (method?: string): Promise<Registration> => {
  const res = await send("/oauth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "Example app",
      redirect_uris: [REDIRECT],
      ...(method ? { token_endpoint_auth_method: method } : {}),
    }),
  });
  assertEquals(res.status, 201);
  return await res.json();
};

const authorize = async (
  clientId: string,
  params: Record<string, string> = {},
) =>
  await send(`/oauth/authorize?${new URLSearchParams({
    client_id: clientId,
    redirect_uri: REDIRECT,
    response_type: "code",
    scope: "openid email profile",
    state: "st",
    code_challenge: await s256Challenge(VERIFIER),
    code_challenge_method: "S256",
    ...params,
  })}`);

/** The signed request the consent page hands to its client code. */
const requestTokenIn = async (page: Response): Promise<string> => {
  assertEquals(page.status, 200);
  const token = /eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/.exec(await page.text())?.[0];
  assert(token, "the page carries a request token");
  return token;
};

/** A browser signed in as a new user, `authTime` as given. */
const signedInBrowser = async (authTime?: number) => {
  const userId = crypto.randomUUID();
  const { fetchDpop, thumbprint } = await init({
    keyStore: new InMemoryKeyRepository(),
    fetch: (input: RequestInfo | URL, init?: RequestInit) =>
      router.fetch(new Request(input, init)),
  });
  await sessionRepository.update(thumbprint, () => ({ userId, authTime }));
  const approve = async (requestToken: string) =>
    await fetchDpop(`${idpOrigin}/oauth/authorize/approve`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        request_token: requestToken,
        decision: "approve",
      }),
    });
  return { userId, thumbprint, approve };
};

const codeFrom = async (approved: Response): Promise<string> => {
  assertEquals(approved.status, 200);
  const { redirect } = await approved.json();
  const url = new URL(redirect);
  assertEquals(url.searchParams.get("state"), "st");
  return url.searchParams.get("code")!;
};

const token = (
  body: Record<string, string>,
  headers: Record<string, string> = {},
) =>
  send("/oauth/token", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      ...headers,
    },
    body: new URLSearchParams(body).toString(),
  });

const codeGrant = (code: string) => ({
  grant_type: "authorization_code",
  code,
  redirect_uri: REDIRECT,
  code_verifier: VERIFIER,
});

const basic = (id: string, secret: string) => ({
  authorization: `Basic ${btoa(`${id}:${secret}`)}`,
});

const userinfo = (accessToken: string, method = "GET") =>
  send("/oauth/userinfo", {
    method,
    headers: { authorization: `Bearer ${accessToken}` },
  });

/** What the client gets back with `error`, as an authorization response. */
const errorOf = async (res: Response) => {
  await res.body?.cancel();
  assertEquals(res.status, 302);
  const url = new URL(res.headers.get("location")!);
  assertEquals(url.origin + url.pathname, REDIRECT);
  assertEquals(url.searchParams.get("state"), "st");
  return url.searchParams.get("error");
};

Deno.test("oidc: a confidential client signs a user in", async () => {
  const client = await register("client_secret_basic");
  assertEquals(client.token_endpoint_auth_method, "client_secret_basic");
  assertEquals(client.client_secret_expires_at, 0);

  const authTime = now() - 5;
  const browser = await signedInBrowser(authTime);
  await setNickname(browser.userId, "くぼ");
  const page = await authorize(client.client_id, { nonce: "n-1" });
  const code = await codeFrom(
    await browser.approve(await requestTokenIn(page)),
  );

  const res = await token(
    codeGrant(code),
    basic(client.client_id, client.client_secret!),
  );
  assertEquals(res.status, 200);
  const set = await res.json();
  assertEquals(set.token_type, "Bearer");
  // `email` was asked for and is not kept here, so it is not granted.
  assertEquals(set.scope, "openid profile");

  // The ID token verifies against the published keys, as a client would do it.
  const jwks = await (await send("/.well-known/jwks.json")).json();
  const { payload } = await jwtVerify(set.id_token, createLocalJWKSet(jwks), {
    issuer: idpOrigin,
    audience: client.client_id,
  });
  assertEquals(payload.sub, browser.userId);
  assertEquals(payload.nonce, "n-1");
  assertEquals(payload.auth_time, authTime);
  assertEquals(payload.name, "くぼ");
  assert(typeof payload.iat === "number" && typeof payload.exp === "number");

  for (const method of ["GET", "POST"]) {
    const info = await userinfo(set.access_token, method);
    assertEquals(info.status, 200);
    assertEquals(await info.json(), {
      sub: browser.userId,
      name: "くぼ",
      nickname: "くぼ",
    });
  }

  // A refresh keeps who and when, and leaves the nonce to the sign-in.
  const refreshed = await token(
    { grant_type: "refresh_token", refresh_token: set.refresh_token },
    basic(client.client_id, client.client_secret!),
  );
  assertEquals(refreshed.status, 200);
  const again = decodeJwt((await refreshed.json()).id_token);
  assertEquals(again.sub, browser.userId);
  assertEquals(again.auth_time, authTime);
  assertEquals(again.nonce, undefined);
});

Deno.test("oidc: a confidential client cannot redeem without its secret", async () => {
  const client = await register("client_secret_post");
  const browser = await signedInBrowser();
  const page = await authorize(client.client_id);
  const code = await codeFrom(
    await browser.approve(await requestTokenIn(page)),
  );
  const id = client.client_id;

  for (
    const attempt of [
      () => token({ ...codeGrant(code), client_id: id }),
      () => token({ ...codeGrant(code), client_id: id, client_secret: "no" }),
      () => token(codeGrant(code), basic(id, "no")),
      () => token(codeGrant(code), basic("dcr_unknown", "no")),
      () => token(codeGrant(code), { authorization: "Basic %%%" }),
    ]
  ) {
    const res = await attempt();
    assertEquals(res.status, 401);
    assertEquals(res.headers.get("www-authenticate"), "Basic");
    assertEquals((await res.json()).error, "invalid_client");
  }

  const both = await token(
    { ...codeGrant(code), client_secret: client.client_secret! },
    basic(id, client.client_secret!),
  );
  assertEquals(both.status, 400);
  await both.body?.cancel();

  // None of that spent the code.
  const ok = await token({
    ...codeGrant(code),
    client_id: id,
    client_secret: client.client_secret!,
  });
  assertEquals(ok.status, 200);
  await ok.body?.cancel();
});

Deno.test("oidc: a public client signs in with PKCE alone", async () => {
  const client = await register();
  assertEquals(client.token_endpoint_auth_method, "none");
  assertEquals(client.client_secret, undefined);
  const browser = await signedInBrowser();
  const page = await authorize(client.client_id, { scope: "openid" });
  const code = await codeFrom(
    await browser.approve(await requestTokenIn(page)),
  );
  const res = await token({ ...codeGrant(code), client_id: client.client_id });
  assertEquals(res.status, 200);
  const set = await res.json();
  assertEquals(decodeJwt(set.id_token).sub, browser.userId);
  assertEquals(await (await userinfo(set.access_token)).json(), {
    sub: browser.userId,
  });
});

Deno.test("oidc: prompt=login needs a sign-in made after the request", async () => {
  const client = await register("client_secret_basic");
  const page = await authorize(client.client_id, {
    prompt: "login",
    max_age: "0",
  });
  const requestToken = await requestTokenIn(page);

  // Signed in before the request, or at a time nobody recorded: not enough.
  for (const authTime of [now() - 60, undefined]) {
    const res = await (await signedInBrowser(authTime)).approve(requestToken);
    assertEquals(res.status, 403);
    assertStringIncludes((await res.json()).message, "sign in again");
  }

  // The same request, picked up again after signing in at Google.
  const resumed = await send(
    `/oauth/authorize?${new URLSearchParams({ resume: requestToken })}`,
  );
  assertEquals(await requestTokenIn(resumed), requestToken);
  const authTime = now() + 1;
  const browser = await signedInBrowser(authTime);
  const res = await token(
    codeGrant(await codeFrom(await browser.approve(requestToken))),
    basic(client.client_id, client.client_secret!),
  );
  assertEquals(decodeJwt((await res.json()).id_token).auth_time, authTime);
});

Deno.test("oidc: max_age accepts a recent enough sign-in", async () => {
  const client = await register();
  const requestToken = await requestTokenIn(
    await authorize(client.client_id, { max_age: "300" }),
  );
  const recent = await (await signedInBrowser(now() - 60)).approve(
    requestToken,
  );
  assertEquals(recent.status, 200);
  await recent.body?.cancel();
  const old = await (await signedInBrowser(now() - 600)).approve(requestToken);
  assertEquals(old.status, 403);
  await old.body?.cancel();
});

Deno.test("oidc: resume refuses a token that is not an authorization request", async () => {
  const res = await send("/oauth/authorize?resume=nope");
  assertEquals(res.status, 400);
  await res.body?.cancel();
});

Deno.test("oidc: what is not supported goes back to the client as an error", async () => {
  const { client_id } = await register();
  for (
    const [params, error] of [
      [{ prompt: "none" }, "interaction_required"],
      [{ request: "x" }, "request_not_supported"],
      [{ request_uri: "https://a.example/r" }, "request_uri_not_supported"],
      [{ response_mode: "form_post" }, "invalid_request"],
      [{ max_age: "soon" }, "invalid_request"],
      [{ response_type: "id_token" }, "unsupported_response_type"],
      // Without `openid`, a request still has to name its resource.
      [{ scope: "mcp" }, "invalid_target"],
      [{ resource: "not a url" }, "invalid_target"],
    ] as [Record<string, string>, string][]
  ) {
    assertEquals(await errorOf(await authorize(client_id, params)), error);
  }
});

Deno.test("oidc: UserInfo takes only a sign-in's own access token", async () => {
  const none = await send("/oauth/userinfo");
  assertEquals(none.status, 401);
  assertEquals(none.headers.get("www-authenticate"), "Bearer");
  await none.body?.cancel();

  // A token bound to an MCP server is that server's to use, not this one's.
  const client = await register();
  const browser = await signedInBrowser();
  const page = await authorize(client.client_id, {
    scope: "openid mcp",
    resource: "https://mcp.example.com",
  });
  const code = await codeFrom(
    await browser.approve(await requestTokenIn(page)),
  );
  const set = await (await token({
    ...codeGrant(code),
    client_id: client.client_id,
  })).json();
  assertEquals(set.scope, "openid mcp");
  assertEquals(decodeJwt(set.access_token).aud, "https://mcp.example.com");

  for (const bad of [set.access_token, set.id_token, set.refresh_token, "x"]) {
    const res = await userinfo(bad);
    assertEquals(res.status, 401);
    assertStringIncludes(
      res.headers.get("www-authenticate")!,
      "invalid_token",
    );
    await res.body?.cancel();
  }
});
