/**
 * Build entrypoint: bundles the client JS into `main/bundled/`, and
 * mirrors the static assets that need no build (icons, `style.css`) into
 * the same directory so a single `staticFiles` middleware can serve
 * everything.
 */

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
  // Plain CSS: the reset and root styles (see the file's header).
  await copy(`${ASSETS}/style.css`, `${BUNDLED}/style.css`, {
    overwrite: true,
  });
}

if (import.meta.main) {
  const [js] = await Promise.all([buildJs(), copyStaticAssets()]);
  console.log("[bundler] js complete", js);
  console.log("[bundler] static assets copied");
}
