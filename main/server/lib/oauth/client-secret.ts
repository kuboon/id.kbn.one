/**
 * Client secrets: 256 random bits, shown once at registration. Only the
 * SHA-256 is stored; with that much entropy there is nothing to guess, so a
 * slow password hash would add nothing.
 */

const base64url = (bytes: Uint8Array): string =>
  bytes.toBase64({ alphabet: "base64url", omitPadding: true });

export const newClientSecret = (): string =>
  base64url(crypto.getRandomValues(new Uint8Array(32)));

export const hashClientSecret = async (secret: string): Promise<string> =>
  base64url(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret)),
    ),
  );
