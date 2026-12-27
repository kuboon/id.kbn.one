import { assert, assertEquals, assertRejects } from "@std/assert";

import { oauthClientRepo } from "../../repositories.ts";
import { redirectUriAllowed } from "./cimd.ts";
import { DcrError, registerClient, resolveRegisteredClient } from "./dcr.ts";

Deno.test("registerClient: stores a public client and resolves it", async () => {
  const res = await registerClient({
    client_name: "Muse",
    redirect_uris: ["https://client.example.com/cb"],
    token_endpoint_auth_method: "private_key_jwt",
  });
  const clientId = res.client_id as string;
  assert(clientId.startsWith("dcr_"));
  assertEquals(res.token_endpoint_auth_method, "none");
  assertEquals(res.client_secret, undefined);
  assertEquals(res.grant_types, ["authorization_code", "refresh_token"]);
  assertEquals(res.response_types, ["code"]);
  assertEquals(res.client_name, "Muse");

  const client = await resolveRegisteredClient(clientId);
  assertEquals(client?.redirectUris, ["https://client.example.com/cb"]);
  assertEquals(client?.clientName, "Muse");
});

Deno.test("registerClient: hands out a secret and keeps only its hash", async () => {
  const res = await registerClient({
    redirect_uris: ["https://client.example.com/cb"],
    token_endpoint_auth_method: "client_secret_basic",
  });
  const secret = res.client_secret as string;
  assertEquals(secret.length, 43);
  assertEquals(res.client_secret_expires_at, 0);
  const stored = await oauthClientRepo.entry(res.client_id as string).get();
  assert(stored?.secretHash);
  assert(!JSON.stringify(stored).includes(secret));
});

Deno.test("resolveRegisteredClient: unknown or CIMD ids give null", async () => {
  assertEquals(await resolveRegisteredClient("dcr_nope"), null);
  assertEquals(
    await resolveRegisteredClient("https://client.example.com/id.json"),
    null,
  );
});

Deno.test("registerClient: accepts loopback http and private-use schemes", async () => {
  const res = await registerClient({
    redirect_uris: [
      "http://127.0.0.1/callback",
      "http://localhost:8080/cb",
      "com.example.app:/oauth",
    ],
  });
  assertEquals((res.redirect_uris as string[]).length, 3);
});

Deno.test("registerClient: rejects bad redirect_uris", async () => {
  for (
    const uris of [
      undefined,
      [],
      ["http://example.com/cb"],
      ["https://example.com/cb#frag"],
      ["javascript:alert(1)"],
      ["not a url"],
    ]
  ) {
    await assertRejects(
      () => registerClient({ redirect_uris: uris }),
      DcrError,
    );
  }
});

Deno.test("registerClient: rejects unsupported grant/response types", async () => {
  await assertRejects(
    () =>
      registerClient({
        redirect_uris: ["https://client.example.com/cb"],
        grant_types: ["client_credentials"],
      }),
    DcrError,
    "grant_types",
  );
  await assertRejects(
    () =>
      registerClient({
        redirect_uris: ["https://client.example.com/cb"],
        response_types: ["token"],
      }),
    DcrError,
    "response_types",
  );
});

Deno.test("redirectUriAllowed: loopback IP matches any port", () => {
  const client = {
    clientId: "dcr_x",
    redirectUris: ["http://127.0.0.1/callback", "http://localhost:8080/cb"],
  };
  assert(redirectUriAllowed(client, "http://127.0.0.1:53124/callback"));
  assert(!redirectUriAllowed(client, "http://127.0.0.1:53124/other"));
  // `localhost` is not an IP literal: exact match only.
  assert(redirectUriAllowed(client, "http://localhost:8080/cb"));
  assert(!redirectUriAllowed(client, "http://localhost:9090/cb"));
});
