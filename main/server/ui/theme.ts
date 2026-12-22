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
import light from "../../client/ui/themes/light.ts";
import dark from "../../client/ui/themes/dark.ts";
import cupcake from "../../client/ui/themes/cupcake.ts";
import synthwave from "../../client/ui/themes/synthwave.ts";
import retro from "../../client/ui/themes/retro.ts";
import dracula from "../../client/ui/themes/dracula.ts";
import business from "../../client/ui/themes/business.ts";
import nord from "../../client/ui/themes/nord.ts";
import lofi from "../../client/ui/themes/lofi.ts";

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
