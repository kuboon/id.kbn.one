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
        })]}
      >
        <h1
          mix={[css({
            fontSize: "1.875rem",
            lineHeight: "2.25rem",
            fontWeight: "700",
          })]}
        >
          kbn.one ID
        </h1>
      </header>
      <Index googleEnabled={handle.props.googleEnabled} />
    </main>
  );
}
