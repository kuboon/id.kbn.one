/**
 * Document — the persistent HTML shell + content `<Frame>`.
 *
 * Direct page loads render the full document; clicks on links with
 * `data-rmx-target="content"` swap the frame body via the client runtime.
 * All page-specific JS is loaded via the clientEntry hydration markers
 * the framework emits, so the only `<script>` we need in `<head>` is the
 * runtime boot at `/mod.js`.
 */

import { Frame, type Handle } from "@remix-run/component";
import { siteName } from "../config.ts";
import { routes } from "../routes.ts";
import * as ui from "../../client/ui/styles.ts";

type DocumentProps = {
  initialSrc: string;
};

const THEMES = [
  { value: "default", label: "Default" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "cupcake", label: "Cupcake" },
  { value: "synthwave", label: "Synthwave" },
  { value: "retro", label: "Retro" },
  { value: "dracula", label: "Dracula" },
  { value: "business", label: "Business" },
  { value: "nord", label: "Nord" },
  { value: "lofi", label: "Lo-Fi" },
] as const;

export function Document(handle: Handle<DocumentProps>) {
  return () => (
    <html lang="ja">
      <head>
        <meta charset="UTF-8" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1.0, interactive-widget=resizes-content"
        />
        <meta name="theme-color" content="#1d4ed8" />
        <title>{siteName}</title>
        <link rel="icon" href="data:image/png;base64,iVBORw0KGgo=" />
        <link rel="manifest" href="/manifest.json" />
        <script async type="module" src="/mod.js"></script>
        <link rel="stylesheet" href="/themes.css" />
        <link rel="stylesheet" href="/style.css" />
      </head>
      <body class="min-h-screen bg-base-100 text-base-content">
        <header class="bg-base-200 shadow-sm" mix={[ui.navbar]}>
          <div mix={[ui.navbarStart]}>
            <a
              class="text-xl"
              mix={[ui.btn({ variant: "ghost" })]}
              href={routes.home.href()}
              data-rmx-target="content"
            >
              {siteName}
            </a>
          </div>
          <nav class="gap-2" mix={[ui.navbarEnd]}>
            <a
              mix={[ui.btn({ variant: "ghost", size: "sm" })]}
              href={routes.docs.href()}
              data-rmx-target="content"
            >
              Docs
            </a>
            <div mix={[ui.dropdown]}>
              <div
                tabindex={0}
                role="button"
                mix={[ui.btn({ variant: "ghost", size: "sm" })]}
                aria-label="Theme"
              >
                Theme
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                  class="inline-block opacity-60"
                >
                  <path d="M5 7l5 5 5-5H5z" />
                </svg>
              </div>
              <ul
                tabindex={-1}
                class="bg-base-300 rounded-box z-10 w-52 p-2 shadow-2xl"
                mix={[ui.dropdownContentEnd]}
              >
                {THEMES.map(({ value, label }) => (
                  <li>
                    <input
                      type="radio"
                      name="theme-dropdown"
                      class="theme-controller w-full justify-start"
                      mix={[
                        ui.btn({ variant: "ghost", size: "sm", block: true }),
                      ]}
                      aria-label={label}
                      value={value}
                    />
                  </li>
                ))}
              </ul>
            </div>
          </nav>
        </header>
        <Frame
          name="content"
          src={handle.props.initialSrc}
          fallback={
            <main class="mx-auto w-full max-w-3xl p-8">
              <p>Loading…</p>
            </main>
          }
        />
      </body>
    </html>
  );
}
