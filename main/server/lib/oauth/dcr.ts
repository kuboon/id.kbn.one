/**
 * OAuth 2.0 Dynamic Client Registration (RFC 7591) for MCP clients that do
 * not publish a Client ID Metadata Document.
 *
 * `POST /oauth/register` takes the client's metadata, stores it, and hands
 * back a generated `client_id`. A client that asks for `client_secret_basic`
 * or `client_secret_post` also gets a `client_secret`, in this response and
 * never again; any other `token_endpoint_auth_method`, or none, makes it a
 * public client, `"none"` (RFC 7591 §3.2.1 lets the server replace a requested
 * value). PKCE is required of both.
 *
 * The two kinds of client never collide: a CIMD `client_id` is an `https:`
 * URL, a registered one is {@link DCR_CLIENT_PREFIX} followed by a UUID.
 */

import { oauthClientRepo } from "../../repositories.ts";
import type { CimdClient } from "./cimd.ts";
import { hashClientSecret, newClientSecret } from "./client-secret.ts";

export const DCR_CLIENT_PREFIX = "dcr_";

/** RFC 7591 §3.2.2 error: `error` is the OAuth error code. */
export class DcrError extends Error {
  constructor(
    readonly error: "invalid_client_metadata" | "invalid_redirect_uri",
    description: string,
  ) {
    super(description);
  }
}

/** What is kept per registered client. */
export interface RegisteredClient {
  redirectUris: string[];
  clientName?: string;
  issuedAt: number;
  /** Set for a client that has a secret (see `client-secret.ts`). */
  secretHash?: string;
}

const MAX_REDIRECT_URIS = 10;
const MAX_URI_LENGTH = 2000;
const MAX_NAME_LENGTH = 200;

const isLoopbackHost = (hostname: string): boolean =>
  hostname === "localhost" || hostname === "127.0.0.1" ||
  hostname === "[::1]";

/**
 * A redirect URI a client may register: `https:` anywhere, `http:` only on
 * loopback (RFC 8252 §7.3), or a private-use scheme for native apps
 * (RFC 8252 §7.1). Never a fragment, never a scheme that runs or embeds
 * content in the browser.
 */
const validateRedirectUri = (value: unknown): string => {
  if (typeof value !== "string" || value.length > MAX_URI_LENGTH) {
    throw new DcrError("invalid_redirect_uri", "redirect_uri must be a string");
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new DcrError(
      "invalid_redirect_uri",
      `redirect_uri is not an absolute URI: ${value}`,
    );
  }
  if (url.hash) {
    throw new DcrError(
      "invalid_redirect_uri",
      "redirect_uri must not contain a fragment",
    );
  }
  const scheme = url.protocol.slice(0, -1).toLowerCase();
  if (scheme === "https") return value;
  if (scheme === "http") {
    if (isLoopbackHost(url.hostname)) return value;
    throw new DcrError(
      "invalid_redirect_uri",
      "http redirect_uri is only allowed on loopback",
    );
  }
  if (
    ["javascript", "data", "file", "blob", "vbscript", "about", "ws", "wss"]
      .includes(scheme)
  ) {
    throw new DcrError(
      "invalid_redirect_uri",
      `redirect_uri scheme is not allowed: ${scheme}`,
    );
  }
  return value; // private-use scheme, e.g. com.example.app:/callback
};

const ensureStringList = (
  value: unknown,
  name: string,
  allowed: readonly string[],
): void => {
  if (value === undefined) return;
  if (!Array.isArray(value) || !value.every((v) => typeof v === "string")) {
    throw new DcrError("invalid_client_metadata", `${name} must be strings`);
  }
  const bad = value.find((v) => !allowed.includes(v));
  if (bad) {
    throw new DcrError(
      "invalid_client_metadata",
      `${name} not supported: ${bad}`,
    );
  }
};

export const SUPPORTED_GRANT_TYPES = [
  "authorization_code",
  "refresh_token",
] as const;

/** The methods that come with a secret. */
export const SECRET_AUTH_METHODS = [
  "client_secret_basic",
  "client_secret_post",
] as const;

/**
 * Validate a registration request (RFC 7591 §2) and store the client.
 * Returns the client information response body (§3.2.1).
 */
export const registerClient = async (
  body: unknown,
  now = Date.now(),
): Promise<Record<string, unknown>> => {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new DcrError(
      "invalid_client_metadata",
      "body must be a JSON object",
    );
  }
  const meta = body as Record<string, unknown>;

  const uris = meta.redirect_uris;
  if (!Array.isArray(uris) || uris.length === 0) {
    throw new DcrError("invalid_redirect_uri", "redirect_uris is required");
  }
  if (uris.length > MAX_REDIRECT_URIS) {
    throw new DcrError("invalid_redirect_uri", "too many redirect_uris");
  }
  const redirectUris = uris.map(validateRedirectUri);

  ensureStringList(meta.grant_types, "grant_types", SUPPORTED_GRANT_TYPES);
  ensureStringList(meta.response_types, "response_types", ["code"]);

  let clientName: string | undefined;
  if (meta.client_name !== undefined) {
    if (typeof meta.client_name !== "string") {
      throw new DcrError(
        "invalid_client_metadata",
        "client_name must be a string",
      );
    }
    clientName = meta.client_name.trim().slice(0, MAX_NAME_LENGTH) ||
      undefined;
  }

  const clientId = `${DCR_CLIENT_PREFIX}${crypto.randomUUID()}`;
  const issuedAt = Math.floor(now / 1000);
  const secretMethod = SECRET_AUTH_METHODS.find((method) =>
    method === meta.token_endpoint_auth_method
  );
  const secret = secretMethod ? newClientSecret() : undefined;
  const secretHash = secret ? await hashClientSecret(secret) : undefined;
  await oauthClientRepo.entry(clientId).update(() => ({
    redirectUris,
    clientName,
    issuedAt,
    ...(secretHash ? { secretHash } : {}),
  }));

  return {
    client_id: clientId,
    client_id_issued_at: issuedAt,
    // 0: it does not expire (§3.2.1 requires saying so).
    ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
    redirect_uris: redirectUris,
    ...(clientName ? { client_name: clientName } : {}),
    token_endpoint_auth_method: secretMethod ?? "none",
    // Left out, OpenID Connect registration takes it to be RS256.
    id_token_signed_response_alg: "ES256",
    grant_types: meta.grant_types ?? [...SUPPORTED_GRANT_TYPES],
    response_types: ["code"],
  };
};

/** Whether `clientId` has the shape of a registered (non-CIMD) client. */
export const isRegisteredClientId = (clientId: string): boolean =>
  clientId.startsWith(DCR_CLIENT_PREFIX);

/** Look up a registered client, or `null` when there is none. */
export const resolveRegisteredClient = async (
  clientId: string,
): Promise<CimdClient | null> => {
  if (!isRegisteredClientId(clientId)) return null;
  const stored = await oauthClientRepo.entry(clientId).get();
  if (!stored) return null;
  return {
    clientId,
    redirectUris: stored.redirectUris,
    clientName: stored.clientName,
  };
};
