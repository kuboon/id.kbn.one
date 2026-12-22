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
import {
  isThemeName,
  loadThemeCss,
  THEME_COOKIE,
  THEME_STYLE_ID,
} from "./ui/themes/mod.ts";

const app = run({
  async loadModule(moduleUrl: string, exportName: string) {
    const mod = await import(moduleUrl);
    return mod[exportName];
  },
});

await app.ready();

// The header's theme menu: load the picked theme (its own chunk), swap it
// into the inlined <style>, and remember it in a cookie for the next page.
document.addEventListener("change", async (event) => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || input.name !== "theme") return;
  const name = input.value;
  if (!isThemeName(name)) return;
  const css = await loadThemeCss(name);
  const style = document.getElementById(THEME_STYLE_ID);
  if (style) style.textContent = css;
  document.cookie = name === "default"
    ? `${THEME_COOKIE}=; path=/; max-age=0; samesite=lax`
    : `${THEME_COOKIE}=${name}; path=/; max-age=31536000; samesite=lax`;
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch((error) => {
    console.warn("Service worker registration failed", error);
  });
}
