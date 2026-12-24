/**
 * The themes the theme menu offers, and how each becomes CSS.
 *
 * Each theme is its own module in `@remix-kbn/daisyui/themes/<name>`, so the
 * browser loads only the one picked: `loadThemeCss()` imports it as its own
 * chunk. The server imports them statically to inline the current one.
 *
 * The choice lives in the `theme` cookie. With none (or `default`), the
 * page follows the OS: light, or dark under `prefers-color-scheme: dark`.
 */

import {
  defaultThemeCss,
  type Theme,
  themeCss,
} from "@remix-kbn/daisyui/themes";

export { defaultThemeCss, type Theme, themeCss };

export const THEMES = [
  { value: "default", label: "Default" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "cupcake", label: "Cupcake" },
  { value: "synthwave", label: "Synthwave" },
  { value: "retro", label: "Retro" },
  { value: "dracula", label: "Dracula" },
  { value: "business", label: "Business" },
  { value: "nord", label: "Nord" },
  { value: "lofi", label: "Lo-Fi" },
] as const;

export type ThemeName = (typeof THEMES)[number]["value"];

export const THEME_COOKIE = "theme";

/** The `<style>` element that carries the current theme. */
export const THEME_STYLE_ID = "theme-vars";

export const isThemeName = (value: unknown): value is ThemeName =>
  THEMES.some((t) => t.value === value);

/** Reads the theme from a `Cookie` header; `default` when absent or unknown. */
export const themeFromCookie = (cookie: string | null): ThemeName => {
  const match = cookie?.match(/(?:^|;\s*)theme=([^;]*)/);
  const value = match ? decodeURIComponent(match[1]) : undefined;
  return isThemeName(value) ? value : "default";
};

/** Loads a theme's module (in the browser, its own chunk) and returns its CSS. */
export const loadThemeCss = async (name: ThemeName): Promise<string> => {
  if (name === "default") {
    const [light, dark] = await Promise.all([
      import("@remix-kbn/daisyui/themes/light"),
      import("@remix-kbn/daisyui/themes/dark"),
    ]);
    return defaultThemeCss(light.default, dark.default);
  }
  const loaders: Record<
    Exclude<ThemeName, "default">,
    () => Promise<{ default: Theme }>
  > = {
    light: () => import("@remix-kbn/daisyui/themes/light"),
    dark: () => import("@remix-kbn/daisyui/themes/dark"),
    cupcake: () => import("@remix-kbn/daisyui/themes/cupcake"),
    synthwave: () => import("@remix-kbn/daisyui/themes/synthwave"),
    retro: () => import("@remix-kbn/daisyui/themes/retro"),
    dracula: () => import("@remix-kbn/daisyui/themes/dracula"),
    business: () => import("@remix-kbn/daisyui/themes/business"),
    nord: () => import("@remix-kbn/daisyui/themes/nord"),
    lofi: () => import("@remix-kbn/daisyui/themes/lofi"),
  };
  return themeCss((await loaders[name]()).default);
};
