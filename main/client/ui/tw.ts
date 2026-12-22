/**
 * Design tokens for `css()`, as typed helpers over the CSS variables that
 * `main/assets/style.css` defines (Tailwind v4's theme, with the same
 * names), and the theme colours from `ui/themes/`.
 *
 * They return CSS values, not styles, so a call site still writes plain
 * `css({ padding: tw.spacing(4) })` and the token stays a variable:
 * changing `--spacing` rescales every gap, padding and margin at once.
 */

/** `n` steps of `--spacing` (0.25rem): `tw.spacing(4)` is Tailwind's `p-4` size. */
export const spacing = (n: number): string =>
  n === 0 ? "0" : `calc(var(--spacing) * ${n})`;

export type TextSize = "sm" | "base" | "lg" | "xl" | "2xl" | "3xl";

/** A step of the type scale, with its line height: spread it, `...tw.text("sm")`. */
export const text = (size: TextSize) => ({
  fontSize: `var(--text-${size})`,
  lineHeight: `var(--text-${size}--line-height)`,
});

export type ThemeColor =
  | "base-100"
  | "base-200"
  | "base-300"
  | "base-content"
  | "primary"
  | "primary-content"
  | "secondary"
  | "accent"
  | "neutral"
  | "info"
  | "success"
  | "warning"
  | "error";

/** A theme colour, optionally at `alpha` percent: `tw.color("base-content", 60)`. */
export const color = (name: ThemeColor, alpha?: number): string =>
  alpha === undefined
    ? `var(--color-${name})`
    : `color-mix(in oklab, var(--color-${name}) ${alpha}%, transparent)`;

export const container = {
  sm: "var(--container-sm)",
  md: "var(--container-md)",
  "3xl": "var(--container-3xl)",
} as const;

export const fontWeight = {
  medium: "var(--font-weight-medium)",
  semibold: "var(--font-weight-semibold)",
  bold: "var(--font-weight-bold)",
} as const;

export const font = {
  sans: "var(--font-sans)",
  mono: "var(--font-mono)",
} as const;

export const leading = { relaxed: "var(--leading-relaxed)" } as const;

export const shadow = {
  sm: "var(--shadow-sm)",
  "2xl": "var(--shadow-2xl)",
} as const;

export const radius = {
  box: "var(--radius-box)",
  field: "var(--radius-field)",
  selector: "var(--radius-selector)",
} as const;

/** Tailwind's `sm:` breakpoint, as a `css()` key. */
export const sm = "@media (width >= 40rem)";
