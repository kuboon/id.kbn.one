/**
 * Build entrypoint: bundles the client JS into `main/bundled/`, writes
 * `style.css` there, and mirrors the icons into the same directory so a
 * single `staticFiles` middleware can serve everything.
 */

import { baseCss } from "@remix-kbn/daisyui/base";
import { copy, ensureDir } from "@std/fs";
import { buildJs } from "./js.ts";

export { buildJs };

const BUNDLED = new URL("../bundled", import.meta.url).pathname;
const CLIENT = new URL("../client", import.meta.url).pathname;
const ASSETS = new URL("../assets", import.meta.url).pathname;

async function copyStaticAssets() {
  await ensureDir(BUNDLED);
  // No manifest.json: it names the instance, so the server renders it
  // (`controllers/manifest.ts`). A copy here would shadow that route, because
  // Workers Static Assets answer before the Worker runs.
  await copy(`${CLIENT}/icons`, `${BUNDLED}/icons`, { overwrite: true });
  // Plain CSS: the package's base styles, then the app's own additions.
  const appCss = await Deno.readTextFile(`${ASSETS}/style.css`);
  await Deno.writeTextFile(`${BUNDLED}/style.css`, `${baseCss}\n${appCss}`);
}

if (import.meta.main) {
  const [js] = await Promise.all([buildJs(), copyStaticAssets()]);
  console.log("[bundler] js complete", js);
  console.log("[bundler] static assets copied");
}
