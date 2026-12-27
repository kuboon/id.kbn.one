import { assert, assertEquals } from "@std/assert";

import router from "../router.ts";
import { s256Challenge } from "../lib/oauth/pkce.ts";
import { issueAuthCode } from "../lib/oauth/tokens.ts";

const VERIFIER = "abcdefghijklmnopqrstuvwxyz0123456789-._~ABCD";
const CLIENT = "https://client.example.com/oauth/metadata.json";
const REDIRECT = "https://client.example.com/cb";
const RESOURCE = "https://mcp.example.com";

const form = (body: Record<string, string>) =>
  router.fetch(
    new Request("http://localhost/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(body).toString(),
    }),
  );

Deno.test("GET /.well-known/oauth-authorization-server returns RFC 8414 metadata", async () => {
  const res = await router.fetch(
    new Request("http://localhost/.well-known/oauth-authorization-server"),
  );
  assertEquals(res.status, 200);
  const meta = await res.json();
  assertEquals(meta.token_endpoint, "http://localhost:3000/oauth/token");
  assertEquals(meta.code_challenge_methods_supported, ["S256"]);
  assert(meta.grant_types_supported.includes("authorization_code"));
  assert(meta.grant_types_supported.includes("refresh_token"));
  assertEquals(
    meta.registration_endpoint,
    "http://localhost:3000/oauth/register",
  );
});

Deno.test("GET /.well-known/openid-configuration describes the same server", async () => {
  const res = await router.fetch(
    new Request("http://localhost/.well-known/openid-configuration"),
  );
  assertEquals(res.status, 200);
  assertEquals(res.headers.get("content-type"), "application/json");
  assertEquals(res.headers.get("access-control-allow-origin"), "*");
  const config = await res.json();

  // The members OpenID Connect Discovery 1.0 requires.
  assertEquals(config.issuer, "http://localhost:3000");
  assertEquals(
    config.authorization_endpoint,
    "http://localhost:3000/oauth/authorize",
  );
  assertEquals(config.token_endpoint, "http://localhost:3000/oauth/token");
  assertEquals(
    config.jwks_uri,
    "http://localhost:3000/.well-known/jwks.json",
  );
  assertEquals(config.response_types_supported, ["code"]);
  assertEquals(config.subject_types_supported, ["public"]);
  assertEquals(config.id_token_signing_alg_values_supported, ["ES256"]);

  assertEquals(
    config.userinfo_endpoint,
    "http://localhost:3000/oauth/userinfo",
  );
  assertEquals(config.scopes_supported, ["openid", "profile", "mcp"]);

  // Everything RFC 8414 metadata says holds here too.
  const oauth = await router.fetch(
    new Request("http://localhost/.well-known/oauth-authorization-server"),
  );
  const { scopes_supported, ...rest } = await oauth.json();
  assertEquals(scopes_supported, ["mcp"]);
  for (const [key, value] of Object.entries(rest)) {
    assertEquals(config[key], value, key);
  }
});

Deno.test("openid-configuration lists nothing the server does not do", async () => {
  const res = await router.fetch(
    new Request("http://localhost/.well-known/openid-configuration"),
  );
  const config = await res.json();
  assertEquals(config.request_uri_parameter_supported, false);
  assertEquals(config.response_modes_supported, ["query"]);
  assert(!config.scopes_supported.includes("email"));

  const jwks = await (await router.fetch(
    new Request(
      `http://localhost${new URL(config.jwks_uri).pathname}`,
    ),
  )).json();
  assertEquals(
    jwks.keys.map((key: { alg: string }) => key.alg),
    config.id_token_signing_alg_values_supported,
  );
});

const register = (body: string) =>
  router.fetch(
    new Request("http://localhost/oauth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    }),
  );

Deno.test("POST /oauth/register issues a client_id usable at /oauth/authorize", async () => {
  const res = await register(JSON.stringify({
    client_name: "Test MCP client",
    redirect_uris: [REDIRECT],
  }));
  assertEquals(res.status, 201);
  assertEquals(res.headers.get("cache-control"), "no-store");
  const info = await res.json();
  assert(info.client_id.startsWith("dcr_"));
  assertEquals(info.token_endpoint_auth_method, "none");

  const authorize = new URL("http://localhost/oauth/authorize");
  authorize.search = new URLSearchParams({
    client_id: info.client_id,
    redirect_uri: REDIRECT,
    response_type: "code",
    code_challenge: await s256Challenge(VERIFIER),
    code_challenge_method: "S256",
    resource: RESOURCE,
  }).toString();
  const page = await router.fetch(new Request(authorize));
  assertEquals(page.status, 200);
  assert((await page.text()).includes("Test MCP client"));
});

Deno.test("POST /oauth/register rejects invalid metadata", async () => {
  const bad = await register(JSON.stringify({ redirect_uris: [] }));
  assertEquals(bad.status, 400);
  assertEquals((await bad.json()).error, "invalid_redirect_uri");

  const notJson = await register("{");
  assertEquals(notJson.status, 400);
  assertEquals((await notJson.json()).error, "invalid_client_metadata");
});

Deno.test("POST /oauth/token exchanges an authorization_code", async () => {
  const code = await issueAuthCode({
    sub: "user-1",
    clientId: CLIENT,
    redirectUri: REDIRECT,
    codeChallenge: await s256Challenge(VERIFIER),
    resource: RESOURCE,
    scope: "mcp",
  });
  const res = await form({
    grant_type: "authorization_code",
    code,
    client_id: CLIENT,
    redirect_uri: REDIRECT,
    code_verifier: VERIFIER,
  });
  assertEquals(res.status, 200);
  assertEquals(res.headers.get("cache-control"), "no-store");
  const body = await res.json();
  assertEquals(body.token_type, "Bearer");
  assert(body.access_token && body.refresh_token);
});

Deno.test("POST /oauth/token rejects an unsupported grant_type", async () => {
  const res = await form({ grant_type: "password" });
  assertEquals(res.status, 400);
  assertEquals((await res.json()).error, "unsupported_grant_type");
});

Deno.test("POST /oauth/token rejects a bad PKCE verifier", async () => {
  const code = await issueAuthCode({
    sub: "user-1",
    clientId: CLIENT,
    redirectUri: REDIRECT,
    codeChallenge: await s256Challenge(VERIFIER),
    resource: RESOURCE,
    scope: "mcp",
  });
  const res = await form({
    grant_type: "authorization_code",
    code,
    client_id: CLIENT,
    redirect_uri: REDIRECT,
    code_verifier: "wrong-verifier-wrong-verifier-wrong-verifier",
  });
  assertEquals(res.status, 400);
  assertEquals((await res.json()).error, "invalid_grant");
});
