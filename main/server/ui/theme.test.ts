import { assert, assertEquals } from "@std/assert";

import router from "../router.ts";
import { themeFromCookie } from "../../client/ui/themes/mod.ts";

Deno.test("themeFromCookie: reads a known theme, else default", () => {
  assertEquals(themeFromCookie("a=1; theme=dracula; b=2"), "dracula");
  assertEquals(themeFromCookie("theme=nope"), "default");
  assertEquals(themeFromCookie(null), "default");
});

const themeStyle = async (cookie?: string) => {
  const res = await router.fetch(
    new Request("http://localhost/docs", {
      headers: cookie ? { cookie } : {},
    }),
  );
  const html = await res.text();
  return html.match(/<style id="theme-vars">([\s\S]*?)<\/style>/)?.[1] ?? "";
};

Deno.test("Document inlines the cookie's theme", async () => {
  const css = await themeStyle("theme=dracula");
  assert(css.includes("--color-primary: oklch(75.461% 0.183 346.812);"));
  assert(!css.includes("prefers-color-scheme"));
});

Deno.test("Document without a theme cookie follows the OS", async () => {
  const css = await themeStyle();
  assert(css.includes("@media (prefers-color-scheme: dark)"));
});
