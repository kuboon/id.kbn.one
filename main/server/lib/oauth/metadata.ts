/**
 * OAuth 2.0 Authorization Server Metadata (RFC 8414) for the MCP
 * authorization server. Served at
 * `/.well-known/oauth-authorization-server`.
 */

import { idpOrigin } from "../../config.ts";
import { SECRET_AUTH_METHODS } from "./dcr.ts";
import { OPENID_SCOPE, PROFILE_SCOPE } from "./oidc.ts";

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
  // Public clients (CIMD, or DCR without a secret) rely on PKCE alone.
  token_endpoint_auth_methods_supported: ["none", ...SECRET_AUTH_METHODS],
  // The sign-in scopes are left to `openidConfiguration`: a client may ask
  // for all it finds here, and an MCP client has no use for them.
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
 * listed.
 */
export const openidConfiguration = () => ({
  ...authorizationServerMetadata(),
  userinfo_endpoint: `${idpOrigin}/oauth/userinfo`,
  scopes_supported: [OPENID_SCOPE, PROFILE_SCOPE, DEFAULT_SCOPE],
  claims_supported: [
    "iss",
    "sub",
    "aud",
    "exp",
    "iat",
    "auth_time",
    "nonce",
    "name",
    "nickname",
  ],
  // Left out, this one defaults to query and fragment.
  response_modes_supported: ["query"],
  // Every client sees the same `sub`: the userId.
  subject_types_supported: ["public"],
  // Required by the spec, and what every JWT of this IdP is signed with. The
  // spec also wants RS256 here, but the only signing key is P-256.
  id_token_signing_alg_values_supported: ["ES256"],
  // Left out, this one defaults to true.
  request_uri_parameter_supported: false,
});
