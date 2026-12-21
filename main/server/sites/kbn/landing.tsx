/**
 * id.kbn.one's landing page (/).
 */

import type { Handle } from "@remix-run/component";
import { Index } from "../../../client/index.tsx";
import type { LandingProps } from "../landing.ts";

export function KbnLanding(handle: Handle<LandingProps>) {
  return () => (
    <main class="mx-auto w-full max-w-md p-6 space-y-6">
      <header class="text-center">
        <h1 class="text-3xl font-bold">kbn.one ID</h1>
      </header>
      <Index googleEnabled={handle.props.googleEnabled} />
    </main>
  );
}
