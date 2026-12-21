/**
 * id.kbn.one's landing page (/).
 */

import { css, type Handle } from "@remix-run/component";
import * as tw from "../../../client/ui/tw.ts";
import { Index } from "../../../client/index.tsx";
import type { LandingProps } from "../landing.ts";

export function KbnLanding(handle: Handle<LandingProps>) {
  return () => (
    <main
      mix={[css({
        marginInline: "auto",
        width: "100%",
        maxWidth: tw.container.md,
        padding: tw.spacing(6),
        ":where(& > :not(:last-child))": {
          marginBlockStart: "0",
          marginBlockEnd: tw.spacing(6),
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
            ...tw.text("3xl"),
            fontWeight: tw.fontWeight.bold,
          })]}
        >
          kbn.one ID
        </h1>
      </header>
      <Index googleEnabled={handle.props.googleEnabled} />
    </main>
  );
}
