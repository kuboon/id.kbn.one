/**
 * Document — the persistent HTML shell + content `<Frame>`.
 *
 * Direct page loads render the full document; clicks on links with
 * `data-rmx-target="content"` swap the frame body via the client runtime.
 * All page-specific JS is loaded via the clientEntry hydration markers
 * the framework emits, so the only `<script>` we need in `<head>` is the
 * runtime boot at `/mod.js`.
 */

import { css, Frame, type Handle } from "@remix-run/component";
import { siteName } from "../config.ts";
import { routes } from "../routes.ts";
import * as ui from "../../client/ui/styles.ts";
import {
  THEME_STYLE_ID,
  type ThemeName,
  THEMES,
} from "../../client/ui/themes/mod.ts";
import { serverThemeCss } from "./theme.ts";

type DocumentProps = {
  initialSrc: string;
  /** The theme from the `theme` cookie; its CSS is inlined in `<head>`. */
  theme: ThemeName;
};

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
        {/* Swapped by mod.ts when the theme menu changes it. */}
        <style id={THEME_STYLE_ID}>
          {serverThemeCss(handle.props.theme)}
        </style>
        <link rel="stylesheet" href="/style.css" />
      </head>
      <body
        mix={[css({
          minHeight: "100vh",
          backgroundColor: "var(--color-base-100)",
          color: "var(--color-base-content)",
        })]}
      >
        <header
          mix={[
            css({
              backgroundColor: "var(--color-base-200)",
              boxShadow: "var(--shadow-sm)",
            }),
            ui.navbar,
          ]}
        >
          <div mix={[ui.navbarStart]}>
            <a
              mix={[
                css({
                  fontSize: "var(--text-xl)",
                  lineHeight: "var(--text-xl--line-height)",
                }),
                ui.btn({ variant: "ghost" }),
              ]}
              href={routes.home.href()}
              data-rmx-target="content"
            >
              {siteName}
            </a>
          </div>
          <nav
            mix={[
              css({
                gap: "calc(var(--spacing) * 2)",
              }),
              ui.navbarEnd,
            ]}
          >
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
                  mix={[css({
                    display: "inline-block",
                    opacity: "0.6",
                  })]}
                >
                  <path d="M5 7l5 5 5-5H5z" />
                </svg>
              </div>
              <ul
                tabindex={-1}
                mix={[
                  css({
                    backgroundColor: "var(--color-base-300)",
                    borderRadius: "var(--radius-box)",
                    zIndex: "10",
                    width: "calc(var(--spacing) * 52)",
                    padding: "calc(var(--spacing) * 2)",
                    boxShadow: "var(--shadow-2xl)",
                  }),
                  ui.dropdownContentEnd,
                ]}
              >
                {THEMES.map(({ value, label }) => (
                  <li>
                    <input
                      type="radio"
                      name="theme"
                      mix={[
                        css({
                          width: "100%",
                          justifyContent: "flex-start",
                        }),
                        ui.btn({ variant: "ghost", size: "sm", block: true }),
                      ]}
                      aria-label={label}
                      value={value}
                      checked={value === handle.props.theme}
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
            <main
              mix={[css({
                marginInline: "auto",
                width: "100%",
                maxWidth: "var(--container-3xl)",
                padding: "calc(var(--spacing) * 8)",
              })]}
            >
              <p>Loading…</p>
            </main>
          }
        />
      </body>
    </html>
  );
}
