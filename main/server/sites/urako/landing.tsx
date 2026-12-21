/**
 * id.urako.jp's landing page (/): the alumni association's own page, with
 * the shared sign-in card in it. Rewrite freely; only `<Index>` is needed for
 * sign-in to work.
 */

import type { Handle } from "@remix-run/component";
import { Index } from "../../../client/index.tsx";
import type { LandingProps } from "../landing.ts";
import * as ui from "../../../client/ui/styles.ts";

export function UrakoLanding(handle: Handle<LandingProps>) {
  return () => (
    <main class="mx-auto w-full max-w-md p-6 space-y-6">
      <header class="text-center space-y-2">
        <h1 class="text-2xl font-bold">埼玉県立浦和高等学校同窓会</h1>
        <p class="text-base-content/70">会員 ID</p>
      </header>

      <div role="status" mix={[ui.alert({ kind: "warning", soft: true })]}>
        <span>現在試験運用中です</span>
      </div>

      <Index googleEnabled={handle.props.googleEnabled} />

      <footer class="text-center text-sm text-base-content/60">
        同窓会ホームページ委員会 大久保
      </footer>
    </main>
  );
}
