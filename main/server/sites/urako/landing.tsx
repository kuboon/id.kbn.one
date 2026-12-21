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
        maxWidth: "var(--container-md)",
        padding: "calc(var(--spacing) * 6)",
        ":where(& > :not(:last-child))": {
          marginBlockStart: "0",
          marginBlockEnd: "calc(var(--spacing) * 6)",
        },
      })]}
    >
      <header
        mix={[css({
          textAlign: "center",
          ":where(& > :not(:last-child))": {
            marginBlockStart: "0",
            marginBlockEnd: "calc(var(--spacing) * 2)",
          },
        })]}
      >
        <h1
          mix={[css({
            fontSize: "var(--text-2xl)",
            lineHeight: "var(--text-2xl--line-height)",
            fontWeight: "var(--font-weight-bold)",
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
          fontSize: "var(--text-sm)",
          lineHeight: "var(--text-sm--line-height)",
          color:
            "color-mix(in oklab, var(--color-base-content) 60%, transparent)",
        })]}
      >
        同窓会ホームページ委員会 大久保
      </footer>
    </main>
  );
}
