/**
 * GET / — sign-in landing page (passkey, and Google when configured).
 */

import type { RequestHandler } from "@remix-run/fetch-router";
import { Index } from "../../client/index.tsx";
import { googleOAuth } from "../config.ts";
import { renderPage } from "../utils/render.tsx";

export const homeAction: RequestHandler = (context) => {
  return renderPage(context, <Index googleEnabled={!!googleOAuth} />);
};
