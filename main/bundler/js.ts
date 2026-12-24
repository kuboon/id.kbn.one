/**
 * Client-side JS/TSX bundling via `Deno.bundle` (unstable).
 *
 * Each entrypoint under `main/client/` is compiled to a same-named `.js`
 * (with linked sourcemap) under `main/bundled/`, served by the router via
 * `staticFiles`.
 */

/**
 * `mod.ts` is bundled on its own with code splitting, so each theme it
 * loads on demand (`@remix-kbn/daisyui/themes/<name>`) becomes its own chunk. The rest stay
 * single files: `sw.js` and `rp.js` are loaded where relative chunk
 * imports would not resolve (the service worker scope, other origins).
 */
const SPLIT_ENTRIES = ["mod.ts"] as const;

const CLIENT_ENTRIES = [
  "index.tsx",
  "me.tsx",
  "authorize.tsx",
  "oauth-authorize.tsx",
  "sw.ts",
  "rp.ts",
] as const;

export async function buildJs(
  { minify = false, write = true }: { minify?: boolean; write?: boolean } = {},
) {
  const resolve = (p: string) => import.meta.resolve(`../client/${p}`);
  const options = {
    outputDir: new URL("../bundled", import.meta.url).pathname,
    platform: "browser",
    sourcemap: "linked",
    minify,
    write,
  } as const;
  const [split, single] = await Promise.all([
    Deno.bundle({
      ...options,
      entrypoints: SPLIT_ENTRIES.map(resolve),
      codeSplitting: true,
    }),
    Deno.bundle({ ...options, entrypoints: CLIENT_ENTRIES.map(resolve) }),
  ]);
  return {
    success: split.success && single.success,
    errors: [...split.errors, ...single.errors],
    warnings: [...split.warnings, ...single.warnings],
  };
}
