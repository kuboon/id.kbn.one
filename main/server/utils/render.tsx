/**
 * Render helpers for shell + frame content.
 *
 * `renderPage(context, fragment)` emits:
 *   - just the fragment, when the request carries the `X-Remix-Frame: true` header
 *   - the full Document shell otherwise, with the current URL as the
 *     initial frame src. The shell's resolveFrame dispatches back into the
 *     same router to fetch the fragment.
 *
 * Page-specific JS is loaded via clientEntry hydration markers emitted by
 * the framework, so renderPage takes no script-list option — only the
 * runtime boot at `/mod.js` lives in `<head>`.
 */

import type { RemixNode } from "@remix-run/component";
import { renderToStream } from "@remix-run/component/server";
import type { RequestContext, Router } from "@remix-run/fetch-router";
import { createHtmlResponse } from "@remix-run/response/html";

import { Document } from "../ui/document.tsx";
import { themeFromCookie } from "../../client/ui/themes/mod.ts";

export const FRAME_HEADER = "x-remix-frame";
export const TARGET_HEADER = "x-remix-target";

export const isFrameRequest = (request: Request): boolean =>
  request.headers.get(FRAME_HEADER) === "true";

export function renderFragment(body: RemixNode, init?: ResponseInit): Response {
  const headers = new Headers(init?.headers);
  if (!headers.has("Content-Type")) {
    headers.set("Content-Type", "text/html; charset=utf-8");
  }
  return new Response(renderToStream(body), { ...init, headers });
}

export function renderPage(
  context: RequestContext,
  fragment: RemixNode,
): Response {
  if (isFrameRequest(context.request)) {
    return renderFragment(fragment);
  }
  return renderShell(context, fragment);
}

export function renderShell(
  context: RequestContext,
  fragment?: RemixNode,
): Response {
  const { request, router } = context;
  const url = new URL(request.url);
  const initialSrc = url.pathname + url.search;

  const theme = themeFromCookie(request.headers.get("cookie"));

  const stream = renderToStream(
    <Document initialSrc={initialSrc} theme={theme} />,
    {
      frameSrc: request.url,
      resolveFrame: async (src, target, frameContext) => {
        // For the initial render we already have the fragment — short-circuit
        // to avoid the recursive router fetch.
        if (fragment && src === request.url && target === "content") {
          return renderToStream(fragment);
        }
        return await resolveFrameViaRouter(
          router,
          request,
          src,
          target,
          frameContext,
        );
      },
    },
  );
  return createHtmlResponse(stream);
}

async function resolveFrameViaRouter(
  router: Router,
  request: Request,
  src: string,
  target?: string,
  frameContext?: { currentFrameSrc?: string },
) {
  const base = frameContext?.currentFrameSrc ?? request.url;
  const url = new URL(src, base);

  const headers = new Headers({
    accept: "text/html",
    [FRAME_HEADER]: "true",
  });
  if (target) headers.set(TARGET_HEADER, target);

  const cookie = request.headers.get("cookie");
  if (cookie) headers.set("cookie", cookie);
  const dpop = request.headers.get("dpop");
  if (dpop) headers.set("dpop", dpop);

  const response = await router.fetch(
    new Request(url, { method: "GET", headers, signal: request.signal }),
  );
  return response.body!;
}
