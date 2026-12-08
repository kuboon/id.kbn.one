/**
 * Start a Google sign-in on the current DPoP session.
 *
 * `POST /google/start` is DPoP-authenticated, so the server learns which
 * session to sign in before the browser leaves for Google. It answers with
 * Google's authorization URL; after the user consents, Google sends the
 * browser to `/google/callback`, which signs the session in and redirects to
 * `returnTo` — a path on this origin, usually the page that started it, which
 * then finds itself signed in.
 *
 * Only offered when the server says Google sign-in is configured.
 */
export const startGoogleSignIn = async (
  fetchDpop: typeof fetch,
  returnTo: string,
): Promise<void> => {
  const response = await fetchDpop("/google/start", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ return_to: returnTo }),
  });
  if (!response.ok) {
    throw new Error(
      `Google サインインを開始できませんでした (HTTP ${response.status})`,
    );
  }
  const { url } = await response.json() as { url?: unknown };
  if (typeof url !== "string") {
    throw new Error("Google サインインを開始できませんでした");
  }
  location.assign(url);
};
