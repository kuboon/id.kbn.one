/**
 * The current theme's CSS for the server to inline in the page, so the
 * first paint already has it. Imports every theme statically: the server
 * bundle may hold them all, the browser loads only the one picked
 * (`loadThemeCss` in the client).
 */

import {
  defaultThemeCss,
  type Theme,
  themeCss,
  type ThemeName,
} from "../../client/ui/themes/mod.ts";
import light from "@remix-kbn/daisyui/themes/light";
import dark from "@remix-kbn/daisyui/themes/dark";
import cupcake from "@remix-kbn/daisyui/themes/cupcake";
import synthwave from "@remix-kbn/daisyui/themes/synthwave";
import retro from "@remix-kbn/daisyui/themes/retro";
import dracula from "@remix-kbn/daisyui/themes/dracula";
import business from "@remix-kbn/daisyui/themes/business";
import nord from "@remix-kbn/daisyui/themes/nord";
import lofi from "@remix-kbn/daisyui/themes/lofi";

const THEME_VARS: Record<Exclude<ThemeName, "default">, Theme> = {
  light,
  dark,
  cupcake,
  synthwave,
  retro,
  dracula,
  business,
  nord,
  lofi,
};

export const serverThemeCss = (name: ThemeName): string =>
  name === "default"
    ? defaultThemeCss(light, dark)
    : themeCss(THEME_VARS[name]);
