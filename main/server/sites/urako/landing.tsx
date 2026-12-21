/**
 * id.urako.jp's landing page (/): the alumni association's own page, with
 * the shared sign-in card in it. Rewrite freely; only `<Index>` is needed for
 * sign-in to work.
 */

import { css, type Handle } from "@remix-run/component";
import { Index } from "../../../client/index.tsx";
import type { LandingProps } from "../landing.ts";
import * as ui from "../../../client/ui/styles.ts";

export function UrakoLanding(handle: Handle<LandingProps>) {
  return () => (
    <main
      mix={[css({
        marginInline: "auto",
        width: "100%",
        maxWidth: "28rem",
        padding: "1.5rem",
        ":where(& > :not(:last-child))": {
          marginBlockStart: "0",
          marginBlockEnd: "1.5rem",
        },
      })]}
    >
      <header
        mix={[css({
          textAlign: "center",
          ":where(& > :not(:last-child))": {
            marginBlockStart: "0",
            marginBlockEnd: "0.5rem",
          },
        })]}
      >
        <h1
          mix={[css({
            fontSize: "1.5rem",
            lineHeight: "2rem",
            fontWeight: "700",
          })]}
        >
          埼玉県立浦和高等学校同窓会
        </h1>
        <p
          mix={[css({
            color:
              "color-mix(in oklab, var(--color-base-content) 70%, transparent)",
          })]}
        >
          会員 ID
        </p>
      </header>

      <div role="status" mix={[ui.alert({ kind: "warning", soft: true })]}>
        <span>現在試験運用中です</span>
      </div>

      <Index googleEnabled={handle.props.googleEnabled} />

      <footer
        mix={[css({
          textAlign: "center",
          fontSize: ".875rem",
          lineHeight: "1.25rem",
          color:
            "color-mix(in oklab, var(--color-base-content) 60%, transparent)",
        })]}
      >
        同窓会ホームページ委員会 大久保
      </footer>
    </main>
  );
}
