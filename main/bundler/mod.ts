/**
 * Build entrypoint: runs the JS bundler and the Tailwind/daisyui CSS
 * compiler in parallel, both writing into `main/bundled/`.
 *
 * Also mirrors static assets that don't need bundling (icons, themes.css)
 * into the same directory so a single `staticFiles` middleware can serve
 * everything.
 */

import { copy, ensureDir } from "@std/fs";
import { buildCss } from "./css.ts";
import { buildJs } from "./js.ts";

export { buildCss, buildJs };

const BUNDLED = new URL("../bundled", import.meta.url).pathname;
const CLIENT = new URL("../client", import.meta.url).pathname;
const ASSETS = new URL("../assets", import.meta.url).pathname;

async function copyStaticAssets() {
  await ensureDir(BUNDLED);
  // No manifest.json: it names the instance, so the server renders it
  // (`controllers/manifest.ts`). A copy here would shadow that route, because
  // Workers Static Assets answer before the Worker runs.
  await copy(`${CLIENT}/icons`, `${BUNDLED}/icons`, { overwrite: true });
  // Plain CSS: the theme variables, which need no Tailwind pass.
  await copy(`${ASSETS}/themes.css`, `${BUNDLED}/themes.css`, {
    overwrite: true,
  });
}

if (import.meta.main) {
  const [js, css] = await Promise.all([
    buildJs(),
    buildCss(),
    copyStaticAssets(),
  ]);
  console.log("[bundler] js complete", js);
  console.log("[bundler] css complete", css);
  console.log("[bundler] static assets copied");
}
