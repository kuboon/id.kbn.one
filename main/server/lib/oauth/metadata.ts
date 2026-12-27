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

/**
 * OpenID Connect Discovery 1.0 metadata. Served at
 * `/.well-known/openid-configuration`.
 *
 * The same authorization server, described in the form that clients and JWT
 * verifiers looking for an OpenID provider read. Only what the server does is
 * listed: it issues no ID token from the token endpoint yet, so `openid` is
 * not in `scopes_supported` and there is no `userinfo_endpoint`. Add them here
 * together with the feature, not before.
 */
export const openidConfiguration = () => ({
  ...authorizationServerMetadata(),
  // Every client sees the same `sub`: the userId.
  subject_types_supported: ["public"],
  // Required by the spec, and what every JWT of this IdP is signed with. The
  // spec also wants RS256 here, but the only signing key is P-256.
  id_token_signing_alg_values_supported: ["ES256"],
  // Left out, this one defaults to true.
  request_uri_parameter_supported: false,
});
