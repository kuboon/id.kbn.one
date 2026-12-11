/**
 * GET / — the landing page, which is each site's own (`sites/<site>/`).
 * All of them carry the shared sign-in card (passkey, and Google when
 * configured).
 */

import type { RequestHandler } from "@remix-run/fetch-router";
import { googleOAuth, siteId } from "../config.ts";
import { KbnLanding } from "../sites/kbn/landing.tsx";
import type { SiteId } from "../sites/mod.ts";
import { UrakoLanding } from "../sites/urako/landing.tsx";
import { renderPage } from "../utils/render.tsx";

const landings = {
  kbn: KbnLanding,
  urako: UrakoLanding,
} satisfies Record<SiteId, unknown>;

export const homeAction: RequestHandler = (context) => {
  const Landing = landings[siteId];
  return renderPage(context, <Landing googleEnabled={!!googleOAuth} />);
};
