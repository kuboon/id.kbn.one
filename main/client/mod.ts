/**
 * Client runtime boot for the frame-based shell.
 *
 * Bundled to `bundled/mod.js` and loaded by every shell response. Hydrates
 * any clientEntry markers and wires up `<a data-rmx-target="content">` clicks
 * to swap just the frame body. Frame loads use the runtime's default
 * resolver, which sends `X-Remix-Frame: true` (and `X-Remix-Target`).
 * Each page's clientEntry (Index / Me / Authorize) handles its own data
 * fetching and rendering;
 * `loadModule` here just dynamic-imports the bundled page module.
 */

import { run } from "@remix-run/component";

const app = run({
  async loadModule(moduleUrl: string, exportName: string) {
    const mod = await import(moduleUrl);
    return mod[exportName];
  },
});

await app.ready();

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch((error) => {
    console.warn("Service worker registration failed", error);
  });
}
