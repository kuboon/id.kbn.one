/**
 * id.kbn.one's landing page (/).
 */

import { css, type Handle } from "@remix-run/component";
import { Index } from "../../../client/index.tsx";
import type { LandingProps } from "../landing.ts";

export function KbnLanding(handle: Handle<LandingProps>) {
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
        })]}
      >
        <h1
          mix={[css({
            fontSize: "var(--text-3xl)",
            lineHeight: "var(--text-3xl--line-height)",
            fontWeight: "var(--font-weight-bold)",
          })]}
        >
          kbn.one ID
        </h1>
      </header>
      <Index googleEnabled={handle.props.googleEnabled} />
    </main>
  );
}
