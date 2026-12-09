/**
 * OAuth 2.0 Authorization Server Metadata (RFC 8414) for the MCP
 * authorization server. Served at
 * `/.well-known/oauth-authorization-server`.
 */

import { idpOrigin } from "../../config.ts";

export const DEFAULT_SCOPE = "mcp";

export const authorizationServerMetadata = () => ({
  issuer: idpOrigin,
  authorization_endpoint: `${idpOrigin}/oauth/authorize`,
  token_endpoint: `${idpOrigin}/oauth/token`,
  registration_endpoint: `${idpOrigin}/oauth/register`,
  jwks_uri: `${idpOrigin}/.well-known/jwks.json`,
  response_types_supported: ["code"],
  grant_types_supported: ["authorization_code", "refresh_token"],
  code_challenge_methods_supported: ["S256"],
  // Public clients (CIMD or DCR) authenticate with PKCE, no client secret.
  token_endpoint_auth_methods_supported: ["none"],
  scopes_supported: [DEFAULT_SCOPE],
  // A client is identified either by a CIMD URL or by a `client_id` issued
  // from `registration_endpoint` (RFC 7591).
  client_id_metadata_document_supported: true,
});
