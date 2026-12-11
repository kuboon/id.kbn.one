/**
 * GET /manifest.json — the PWA manifest.
 *
 * Served by the Worker rather than as a static asset because the name in it
 * is the instance's (`SITE_NAME`), and every instance is served the same
 * built assets.
 */

import { siteName, siteShortName } from "../config.ts";

export const manifestAction = (): Response =>
  new Response(
    JSON.stringify({
      name: siteName,
      short_name: siteShortName,
      description: `${siteName} でパスキーを使ったサインインを提供します。`,
      start_url: "/",
      display: "standalone",
      background_color: "#0f172a",
      theme_color: "#1d4ed8",
      lang: "ja",
      icons: [{ src: "icons/icon.svg", sizes: "any", type: "image/svg+xml" }],
    }),
    {
      headers: {
        "content-type": "application/manifest+json",
        "cache-control": "public, max-age=3600",
      },
    },
  );
