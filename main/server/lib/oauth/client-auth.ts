/**
 * Client authentication at the token endpoint (RFC 6749 §2.3.1).
 *
 * A client registered with a secret has to present it, by either of the two
 * methods; a public one (CIMD, or DCR without a secret) only names itself and
 * is held to PKCE, which applies to both kinds.
 */

import { oauthClientRepo } from "../../repositories.ts";
import { isRegisteredClientId } from "./dcr.ts";
import { OAuthError } from "./tokens.ts";
import { hashClientSecret } from "./client-secret.ts";

const invalidClient = () =>
  new OAuthError("invalid_client", 401, "client authentication failed");

const formDecode = (value: string): string =>
  decodeURIComponent(value.replaceAll("+", " "));

const readBasic = (
  header: string | null,
): { id: string; secret: string } | undefined => {
  const encoded = /^Basic\s+(\S+)$/i.exec(header?.trim() ?? "")?.[1];
  if (!encoded) return undefined;
  try {
    const text = new TextDecoder().decode(Uint8Array.fromBase64(encoded));
    const colon = text.indexOf(":");
    if (colon < 0) throw new Error("no colon");
    return {
      id: formDecode(text.slice(0, colon)),
      secret: formDecode(text.slice(colon + 1)),
    };
  } catch {
    throw invalidClient();
  }
};

/**
 * The authenticated `client_id` of a token request, or `""` when it names
 * none (the grant then refuses it as incomplete). Throws `invalid_client`.
 */
export const authenticateClient = async (
  request: Request,
  form: URLSearchParams,
): Promise<string> => {
  const basic = readBasic(request.headers.get("authorization"));
  const formId = form.get("client_id");
  if (basic && (form.has("client_secret") || (formId && formId !== basic.id))) {
    throw new OAuthError(
      "invalid_request",
      400,
      "use one client authentication method",
    );
  }
  const clientId = basic?.id ?? formId ?? "";
  if (!isRegisteredClientId(clientId)) return clientId;

  const client = await oauthClientRepo.entry(clientId).get();
  if (!client) throw invalidClient();
  if (client.secretHash) {
    const secret = basic?.secret ?? form.get("client_secret") ?? "";
    if (await hashClientSecret(secret) !== client.secretHash) {
      throw invalidClient();
    }
  }
  return clientId;
};
