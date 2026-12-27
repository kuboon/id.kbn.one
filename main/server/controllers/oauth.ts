/**
 * OAuth 2.1 Authorization Server endpoints, for MCP clients and for OpenID
 * Connect sign-in.
 *
 * Metadata, token endpoint and Dynamic Client Registration. The interactive
 * `/oauth/authorize` is in `oauth-authorize.tsx`, UserInfo in `userinfo.ts`.
 */

import type { RequestContext } from "@remix-run/fetch-router";

import { setNoStore } from "../middleware/auth.ts";
import { authenticateClient } from "../lib/oauth/client-auth.ts";
import { DcrError, registerClient } from "../lib/oauth/dcr.ts";
import {
  authorizationServerMetadata,
  openidConfiguration,
} from "../lib/oauth/metadata.ts";
import {
  exchangeAuthCode,
  OAuthError,
  refreshTokens,
  type TokenSet,
} from "../lib/oauth/tokens.ts";

const oauthErrorResponse = (
  error: string,
  status: number,
  description?: string,
): Response =>
  setNoStore(
    Response.json(
      description ? { error, error_description: description } : { error },
      { status },
    ),
  );

const MAX_REGISTRATION_BYTES = 16 * 1024;

const tokenResponse = (set: TokenSet): Response =>
  setNoStore(Response.json(set));

/** Public, cacheable metadata, readable from any origin. */
const metadataResponse = (metadata: Record<string, unknown>): Response =>
  new Response(JSON.stringify(metadata), {
    headers: {
      "content-type": "application/json",
      "cache-control": "public, max-age=3600",
      "access-control-allow-origin": "*",
    },
  });

export const oauthController = {
  /** GET /.well-known/oauth-authorization-server (RFC 8414). */
  metadata(): Response {
    return metadataResponse(authorizationServerMetadata());
  },

  /** GET /.well-known/openid-configuration (OpenID Connect Discovery 1.0). */
  openidConfiguration(): Response {
    return metadataResponse(openidConfiguration());
  },

  /** POST /oauth/token — authorization_code + refresh_token grants. */
  async token(context: RequestContext): Promise<Response> {
    let form: URLSearchParams;
    try {
      form = new URLSearchParams(await context.request.text());
    } catch {
      return oauthErrorResponse("invalid_request", 400, "unreadable body");
    }

    const grantType = form.get("grant_type");
    try {
      const clientId = await authenticateClient(context.request, form);
      if (grantType === "authorization_code") {
        return tokenResponse(
          await exchangeAuthCode({
            code: form.get("code") ?? "",
            clientId,
            redirectUri: form.get("redirect_uri") ?? "",
            codeVerifier: form.get("code_verifier") ?? "",
          }),
        );
      }
      if (grantType === "refresh_token") {
        return tokenResponse(
          await refreshTokens({
            refreshToken: form.get("refresh_token") ?? "",
            clientId,
          }),
        );
      }
      return oauthErrorResponse(
        "unsupported_grant_type",
        400,
        `unsupported grant_type: ${grantType ?? "(none)"}`,
      );
    } catch (error) {
      if (error instanceof OAuthError) {
        const response = oauthErrorResponse(
          error.error,
          error.status,
          error.description,
        );
        // RFC 6749 §5.2: a 401 names the scheme to authenticate with.
        if (error.status === 401) {
          response.headers.set("www-authenticate", "Basic");
        }
        return response;
      }
      throw error;
    }
  },

  /** POST /oauth/register — Dynamic Client Registration (RFC 7591). */
  async register(context: RequestContext): Promise<Response> {
    const text = await context.request.text();
    if (text.length > MAX_REGISTRATION_BYTES) {
      return oauthErrorResponse(
        "invalid_client_metadata",
        400,
        "request too large",
      );
    }
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return oauthErrorResponse(
        "invalid_client_metadata",
        400,
        "body must be JSON",
      );
    }
    try {
      return setNoStore(Response.json(await registerClient(body), {
        status: 201,
      }));
    } catch (error) {
      if (error instanceof DcrError) {
        return oauthErrorResponse(error.error, 400, error.message);
      }
      throw error;
    }
  },
};
