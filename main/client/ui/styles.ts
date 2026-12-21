/**
 * The UI parts, as `css()` mixins: buttons, inputs, cards, alerts and the
 * rest of what the pages used from daisyUI.
 *
 * Each one is a port of the daisyUI 5.7.17 component (MIT License,
 * https://github.com/saadeghi/daisyui) cut down to what this app uses, and
 * reads the theme variables in `main/assets/themes.css` (`--color-primary`,
 * `--radius-field`, `--depth`, ...), so the themes keep working.
 *
 * Every style sits in the nested `@layer ui`, inside the runtime's `rmx`
 * layer. A plain `css()` on the same element, without a layer, therefore
 * wins over it, as a utility class used to win over a daisyUI class.
 *
 * Use: `<button mix={btn({ variant: "primary", block: true })}>`.
 */

import { css } from "@remix-run/component";

type Styles = Parameters<typeof css>[0];

/** Wraps a style object in the `ui` layer, so a call site's own `css()` wins. */
const ui = (styles: Styles) => css({ "@layer ui": styles });

// --- button -----------------------------------------------------------------

export interface BtnOptions {
  /** Colour or style. With none, a neutral button on `--color-base-200`. */
  variant?: "primary" | "error" | "ghost" | "outline";
  size?: "sm" | "xs";
  /** Full width. */
  block?: boolean;
}

const BTN_SIZE = {
  md: { "--fontsize": "0.875rem", "--btn-p": "1rem", "--size-mul": "10" },
  sm: { "--fontsize": "0.75rem", "--btn-p": "0.75rem", "--size-mul": "8" },
  xs: { "--fontsize": "0.6875rem", "--btn-p": "0.5rem", "--size-mul": "6" },
} as const;

const flatButton = {
  "--btn-bg": "#0000",
  "--btn-inset": "0 0 0 0 oklch(0% 0 0 / 0)",
  "--btn-shadow": "0 0 0 0 oklch(0% 0 0 / 0)",
  backgroundImage: "none",
} as const;

const BTN_VARIANT: Record<NonNullable<BtnOptions["variant"]>, Styles> = {
  primary: {
    "--btn-color": "var(--color-primary)",
    "--btn-fg": "var(--color-primary-content)",
  },
  error: {
    "--btn-color": "var(--color-error)",
    "--btn-fg": "var(--color-error-content)",
  },
  ghost: {
    ...flatButton,
    color:
      "var(--btn-rest-fg, var(--btn-color, var(--color-base-content, currentColor)))",
    "--btn-border": "#0000",
  },
  outline: {
    ...flatButton,
    color: "var(--btn-rest-fg, var(--btn-color, var(--color-base-content)))",
    "--btn-border": "var(--btn-color, var(--color-base-content))",
    "--btn-border-style": "solid",
  },
};

/** The raised look of a button that is hovered, focused or checked. */
const btnLifted = {
  "--btn-border":
    "color-mix(in oklab, var(--btn-bg), #000 calc(var(--depth) * 5%))",
  "--btn-border-style": "solid",
  "--btn-inset": "0 0.5px 0 0.5px oklch(100% 0 0 / calc(var(--depth) * 6%))",
  "--btn-shadow":
    "0 3px 2px -2px color-mix(in oklab, var(--btn-bg) calc(var(--depth) * 30%), #0000), 0 4px 3px -2px color-mix(in oklab, var(--btn-bg) calc(var(--depth) * 30%), #0000)",
} as const;

export const btn = (
  { variant, size, block = false }: BtnOptions = {},
) =>
  ui({
    ...BTN_SIZE[size ?? "md"],
    "--size": "calc(var(--size-field, 0.25rem) * var(--size-mul))",
    "--btn-fg": "var(--color-base-content)",
    "--btn-bg": "var(--btn-color, var(--color-base-200))",
    "--btn-border":
      "color-mix(in oklab, var(--btn-color, var(--color-base-200)), #000 calc(var(--depth) * 5%))",
    "--btn-inset": "0 0.5px 0 0.5px oklch(100% 0 0 / calc(var(--depth) * 6%))",
    "--btn-shadow":
      "0 3px 2px -2px color-mix(in oklab, var(--btn-bg) calc(var(--depth) * 30%), #0000), 0 4px 3px -2px color-mix(in oklab, var(--btn-bg) calc(var(--depth) * 30%), #0000)",
    ...(variant ? BTN_VARIANT[variant] : {}),
    display: "inline-flex",
    flexWrap: "nowrap",
    flexShrink: "0",
    alignItems: "center",
    justifyContent: "center",
    gap: "0.375rem",
    width: block ? "100%" : undefined,
    height: "var(--size)",
    paddingInline: "var(--btn-p)",
    fontSize: "var(--fontsize)",
    fontWeight: "600",
    textAlign: "center",
    verticalAlign: "middle",
    cursor: "pointer",
    userSelect: "none",
    touchAction: "manipulation",
    outlineOffset: "2px",
    outlineColor: "var(--btn-color, var(--color-base-content))",
    backgroundColor: "var(--btn-bg)",
    backgroundImage: variant === "ghost" || variant === "outline"
      ? "none"
      : "none, var(--fx-noise)",
    backgroundSize: "auto, calc(var(--noise, 0) * 100%)",
    color: variant === "ghost" || variant === "outline"
      ? BTN_VARIANT[variant].color
      : "var(--btn-fg)",
    borderWidth: "var(--border)",
    borderStyle: "var(--btn-border-style, solid)",
    borderColor: "var(--btn-border)",
    borderStartStartRadius: "var(--join-ss, var(--radius-field))",
    borderStartEndRadius: "var(--join-se, var(--radius-field))",
    borderEndEndRadius: "var(--join-ee, var(--radius-field))",
    borderEndStartRadius: "var(--join-es, var(--radius-field))",
    textShadow: "0 0.5px oklch(100% 0 0 / calc(var(--depth) * 0.15))",
    boxShadow: "var(--btn-inset) inset, var(--btn-shadow)",
    transitionProperty:
      "color, background-color, border-color, box-shadow, transform",
    transitionDuration: "0.2s",
    transitionTimingFunction: "cubic-bezier(0, 0, 0.2, 1)",

    // A radio or checkbox drawn as a button (the theme menu): its
    // aria-label is its text.
    "&:is([type='checkbox'], [type='radio'])": { appearance: "none" },
    "&:is([type='checkbox'], [type='radio'])[aria-label]::after": {
      content: "attr(aria-label)",
    },
    "&:checked": {
      "--btn-color": "var(--color-primary)",
      "--btn-fg": "var(--color-primary-content)",
    },

    "@media (hover: hover)": {
      "&:hover": {
        "--btn-bg":
          "color-mix(in oklab, var(--btn-color, var(--color-base-200)), #000 7%)",
        color: "var(--btn-fg)",
        ...btnLifted,
      },
    },
    "&:active": {
      "--btn-bg":
        "color-mix(in oklab, var(--btn-color, var(--color-base-200)), #000 5%)",
      "--btn-border":
        "color-mix(in oklab, var(--btn-color, var(--color-base-200)), #000 7%)",
      "--btn-border-style": "solid",
      "--btn-inset": "0 0 0 0 oklch(0% 0 0 / 0)",
      "--btn-shadow": "0 0 0 0 oklch(0% 0 0 / 0)",
      color: "var(--btn-fg, var(--color-base-content))",
      translate: "0 0.5px",
    },
    "&:where(:checked, :not([type='radio'], [type='checkbox']):focus-visible)":
      {
        "--btn-bg": "var(--btn-color, var(--color-base-200))",
        color: "var(--btn-fg, var(--color-base-content))",
        isolation: "isolate",
        ...btnLifted,
      },
    "&:focus-visible, &:has(:focus-visible)": {
      isolation: "isolate",
      outlineWidth: "2px",
      outlineStyle: "solid",
    },
    "&:is(:disabled, [disabled], [aria-disabled='true'])": {
      ...flatButton,
      "--btn-border": "#0000",
      pointerEvents: "none",
      color: "color-mix(in oklch, var(--color-base-content) 20%, #0000)",
      backgroundColor: variant === "ghost"
        ? undefined
        : "color-mix(in oklab, var(--color-base-content) 10%, transparent)",
    },
  });

// --- input ------------------------------------------------------------------

const disabledInput = {
  cursor: "not-allowed",
  borderColor: "var(--color-base-200)",
  backgroundColor: "var(--color-base-200)",
  color: "color-mix(in oklab, var(--color-base-content) 40%, transparent)",
  boxShadow: "none",
  "&::placeholder": { color: "var(--color-base-content)", opacity: "0.2" },
} as const;

export const input = ui({
  "--size": "calc(var(--size-field, 0.25rem) * 10)",
  "--input-color": "color-mix(in oklab, var(--color-base-content) 20%, #0000)",
  appearance: "none",
  display: "inline-flex",
  position: "relative",
  flexShrink: "1",
  alignItems: "center",
  gap: "0.5rem",
  width: "clamp(3rem, 20rem, 100%)",
  height: "var(--size)",
  paddingInline: "0.75rem",
  verticalAlign: "middle",
  whiteSpace: "nowrap",
  textAlign: "start",
  cursor: "text",
  touchAction: "manipulation",
  fontSize: "max(var(--font-size, 0rem), 0.875rem)",
  backgroundColor: "var(--color-base-100)",
  border: "var(--border) solid var(--input-color, #0000)",
  boxShadow:
    "0 1px color-mix(in oklab, var(--input-color) calc(var(--depth) * 10%), #0000) inset, 0 -1px oklch(100% 0 0 / calc(var(--depth) * 0.1)) inset",
  borderStartStartRadius: "var(--join-ss, var(--radius-field))",
  borderStartEndRadius: "var(--join-se, var(--radius-field))",
  borderEndEndRadius: "var(--join-ee, var(--radius-field))",
  borderEndStartRadius: "var(--join-es, var(--radius-field))",
  "&:is([type='url'], [type='tel'], [type='email'], [type='number'])": {
    direction: "ltr",
  },
  "&:focus, &:focus-within": {
    "--input-color": "var(--color-base-content)",
    boxShadow:
      "0 1px color-mix(in oklab, var(--input-color) calc(var(--depth) * 10%), #0000)",
    outline: "2px solid var(--input-color)",
    outlineOffset: "2px",
  },
  "@media (pointer: coarse)": {
    "@supports (-webkit-touch-callout: none)": {
      "&:focus, &:focus-within": { "--font-size": "1rem" },
    },
  },
  "&:is(:disabled, [disabled])": disabledInput,
  "fieldset:disabled &": disabledInput,
});

// --- card -------------------------------------------------------------------

export const card = ({ border = false }: { border?: boolean } = {}) =>
  ui({
    position: "relative",
    display: "flex",
    flexDirection: "column",
    borderRadius: "var(--radius-box)",
    outline: "2px solid #0000",
    outlineOffset: "2px",
    transition: "outline 0.2s ease-in-out",
    border: border ? "var(--border) solid var(--color-base-200)" : undefined,
    "&:focus-visible": { outlineColor: "currentColor" },
  });

export const cardBody = ui({
  display: "flex",
  flex: "auto",
  flexDirection: "column",
  gap: "0.5rem",
  // `--card-p` is 0 app-wide (style.css), so a card body has no padding of
  // its own; the pages pad what they need.
  padding: "var(--card-p, 1.5rem)",
  fontSize: "var(--card-fs, 0.875rem)",
  "& p": { flexGrow: "1" },
});

export const cardTitle = ui({
  display: "flex",
  alignItems: "center",
  gap: "0.5rem",
  fontSize: "var(--cardtitle-fs, 1.125rem)",
  fontWeight: "600",
});

// --- alert ------------------------------------------------------------------

export type AlertKind = "info" | "success" | "warning" | "error";

export const alert = (
  { kind, soft = false }: { kind?: AlertKind; soft?: boolean } = {},
) =>
  ui({
    "--alert-color": kind ? `var(--color-${kind})` : undefined,
    "--alert-border-color": soft
      ? "color-mix(in oklab, var(--alert-color, var(--color-base-content)) 10%, var(--color-base-100))"
      : kind
      ? `var(--color-${kind})`
      : "var(--color-base-200)",
    display: "grid",
    gridAutoFlow: "column",
    gridTemplateColumns: "auto",
    justifyContent: "start",
    placeItems: "center start",
    gap: "1rem",
    paddingBlock: "0.75rem",
    paddingInline: "1rem",
    textAlign: "start",
    fontSize: "0.875rem",
    lineHeight: "1.25rem",
    borderRadius: "var(--radius-box)",
    borderWidth: "var(--border)",
    borderStyle: "solid",
    borderColor: "var(--alert-border-color, var(--color-base-200))",
    ...(soft
      ? {
        color: "var(--alert-color, var(--color-base-content))",
        background:
          "color-mix(in oklab, var(--alert-color, var(--color-base-content)) 8%, var(--color-base-100))",
        boxShadow: "none",
        backgroundImage: "none",
      }
      : {
        color: kind
          ? `var(--color-${kind}-content)`
          : "var(--color-base-content)",
        backgroundColor: "var(--alert-color, var(--color-base-200))",
        backgroundImage: "none, var(--fx-noise)",
        backgroundSize: "auto, calc(var(--noise) * 33%)",
        boxShadow:
          "0 3px 0 -2px oklch(100% 0 0 / calc(var(--depth) * 0.08)) inset, 0 1px color-mix(in oklab, color-mix(in oklab, #000 20%, var(--alert-color, var(--color-base-200))) calc(var(--depth) * 20%), #0000), 0 4px 3px -2px oklch(0% 0 0 / calc(var(--depth) * 0.08))",
      }),
    "&:has(:nth-child(2))": { gridTemplateColumns: "auto minmax(auto, 1fr)" },
  });

// --- badge ------------------------------------------------------------------

export const badge = (
  { color, size }: { color?: "success"; size?: "sm" } = {},
) =>
  ui({
    "--badge-color": color ? `var(--color-${color})` : undefined,
    "--badge-bg": "var(--badge-color, var(--color-base-100))",
    "--badge-fg": color
      ? `var(--color-${color}-content)`
      : "var(--color-base-content)",
    "--size": size === "sm"
      ? "calc(var(--size-selector, 0.25rem) * 5)"
      : "calc(var(--size-selector, 0.25rem) * 6)",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "0.5rem",
    width: "fit-content",
    height: "var(--size)",
    paddingInline: "calc(var(--size) / 2 - var(--border))",
    verticalAlign: "middle",
    fontSize: size === "sm" ? "0.75rem" : "0.875rem",
    color: "var(--badge-fg)",
    backgroundColor: "var(--badge-bg)",
    backgroundImage: "none, var(--fx-noise)",
    backgroundSize: "auto, calc(var(--noise) * 100%)",
    border: "var(--border) solid var(--badge-color, var(--color-base-200))",
    borderRadius: "var(--radius-selector)",
  });

// --- join -------------------------------------------------------------------

/**
 * Joins its children (an input and a button) into one control: inner
 * corners square, shared borders overlapped.
 */
export const join = ui({
  "--join-ss": "0",
  "--join-se": "0",
  "--join-es": "0",
  "--join-ee": "0",
  display: "inline-flex",
  alignItems: "stretch",
  "& > * > *": {
    "--join-ss": "initial",
    "--join-se": "initial",
    "--join-es": "initial",
    "--join-ee": "initial",
  },
  "& > :first-child": {
    "--join-ss": "var(--radius-field)",
    "--join-es": "var(--radius-field)",
  },
  "& > :last-child": {
    "--join-se": "var(--radius-field)",
    "--join-ee": "var(--radius-field)",
  },
  "& > :not(:first-child)": {
    marginInlineStart: "calc(var(--border, 1px) * -1)",
  },
});

// --- loading ----------------------------------------------------------------

const spinner = (spin: string, dash: string) =>
  `url("data:image/svg+xml,%3Csvg width='24' height='24' stroke='black' viewBox='0 0 24 24' xmlns='http://www.w3.org/2000/svg'%3E%3Cg transform-origin='center'%3E%3Ccircle cx='12' cy='12' r='9.5' fill='none' stroke-width='3' stroke-linecap='round'%3E%3CanimateTransform attributeName='transform' type='rotate' from='0 12 12' to='360 12 12' dur='${spin}' repeatCount='indefinite'/%3E%3Canimate attributeName='stroke-dasharray' values='0,150;42,150;42,150' keyTimes='0;0.475;1' dur='${dash}' repeatCount='indefinite'/%3E%3Canimate attributeName='stroke-dashoffset' values='0;-16;-59' keyTimes='0;0.475;1' dur='${dash}' repeatCount='indefinite'/%3E%3C/circle%3E%3C/g%3E%3C/svg%3E")`;

/** A spinner, the size of `loading-lg`. */
export const loadingSpinner = ui({
  display: "inline-block",
  width: "calc(var(--size-selector, 0.25rem) * 7)",
  aspectRatio: "1",
  verticalAlign: "middle",
  pointerEvents: "none",
  backgroundColor: "currentColor",
  maskImage: spinner("8s", "6s"),
  maskPosition: "center",
  maskSize: "100%",
  maskRepeat: "no-repeat",
  "@media (prefers-reduced-motion: no-preference)": {
    maskImage: spinner("2s", "1.5s"),
  },
});

// --- fieldset ---------------------------------------------------------------

export const fieldset = ui({
  display: "grid",
  gridTemplateColumns: "1fr",
  gridAutoRows: "max-content",
  gap: "0.375rem",
  paddingBlock: "0.25rem",
  fontSize: "0.75rem",
});

export const fieldsetLegend = ui({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "0.5rem",
  marginBottom: "-0.25rem",
  marginInlineEnd: "auto",
  paddingBlock: "0.5rem",
  fontWeight: "600",
  color: "var(--color-base-content)",
});

export const fieldsetLabel = ui({
  display: "flex",
  alignItems: "center",
  gap: "0.375rem",
  color: "color-mix(in oklab, var(--color-base-content) 60%, transparent)",
});

/** A field's caption above it (daisyUI's `.label`). */
export const label = ui({
  display: "inline-flex",
  alignItems: "center",
  gap: "0.375rem",
  whiteSpace: "nowrap",
  color: "color-mix(in oklab, currentColor 60%, transparent)",
});

// --- link -------------------------------------------------------------------

export const link = ui({
  cursor: "pointer",
  textDecorationLine: "underline",
  "&:focus": { outlineStyle: "none" },
  "&:focus-visible": { outline: "2px solid", outlineOffset: "2px" },
});

// --- modal ------------------------------------------------------------------

/**
 * A modal overlay: a `<dialog>` opened with `showModal()`, or any element
 * rendered with `data-open` while it shows.
 */
export const modal = ui({
  position: "fixed",
  inset: "0",
  zIndex: "999",
  display: "grid",
  placeItems: "center",
  width: "100%",
  maxWidth: "none",
  height: "100%",
  maxHeight: "none",
  margin: "0",
  padding: "0",
  overflow: "clip",
  overscrollBehavior: "contain",
  scrollbarGutter: "auto",
  color: "inherit",
  backgroundColor: "#0000",
  pointerEvents: "none",
  visibility: "hidden",
  transition:
    "overlay 0.3s allow-discrete, visibility 0.3s allow-discrete, background-color 0.3s ease-out, opacity 0.1s ease-out",
  "&::backdrop": { display: "none" },
  "&:is([open], [data-open])": {
    pointerEvents: "auto",
    visibility: "visible",
    opacity: "1",
    backgroundColor: "oklch(0% 0 0 / 0.4)",
    transition:
      "visibility 0s allow-discrete, background-color 0.3s ease-out, opacity 0.1s ease-out",
  },
  "@starting-style": { "&:is([open], [data-open])": { opacity: "0" } },
  // Holds the page still behind the modal (daisyUI's root scroll lock).
  ":root:has(&:is([open], [data-open]))": { "--page-scroll-lock": " " },
});

export const modalBox = ui({
  gridRowStart: "1",
  gridColumnStart: "1",
  width: "91.6667%",
  maxWidth: "32rem",
  maxHeight: "100vh",
  padding: "1.5rem",
  overflowY: "auto",
  overscrollBehavior: "contain",
  backgroundColor: "var(--color-base-100)",
  borderRadius: "var(--radius-box)",
  boxShadow: "0 25px 50px -12px oklch(0% 0 0 / 0.25)",
  opacity: "0",
  scale: "0.95",
  transition:
    "translate 0.3s ease-out, scale 0.3s ease-out, opacity 0.2s ease-out 50ms, box-shadow 0.3s ease-out",
  ":is([open], [data-open]) > &": { opacity: "1", translate: "0", scale: "1" },
});

export const modalAction = ui({
  display: "flex",
  justifyContent: "flex-end",
  gap: "0.5rem",
  marginTop: "1.5rem",
});

/** Fills the overlay behind the box; a click on it closes the modal. */
export const modalBackdrop = ui({
  display: "grid",
  gridRowStart: "1",
  gridColumnStart: "1",
  placeSelf: "stretch",
  zIndex: "-1",
  color: "#0000",
  "& button": { cursor: "pointer" },
});

// --- toast ------------------------------------------------------------------

/** A stack of notices pinned to the top end of the viewport. */
export const toastTopEnd = ui({
  position: "fixed",
  top: "1rem",
  bottom: "auto",
  insetInline: "auto 1rem",
  display: "flex",
  flexDirection: "column",
  gap: "0.5rem",
  width: "max-content",
  maxWidth: "calc(100vw - 2rem)",
  backgroundColor: "#0000",
  "@media (prefers-reduced-motion: no-preference)": {
    "& > *": { animation: "ui-toast 0.25s ease-out" },
  },
  "@keyframes ui-toast": {
    "0%": { opacity: "0", scale: "0.9" },
    "100%": { opacity: "1", scale: "1" },
  },
});

// --- navbar -----------------------------------------------------------------

export const navbar = ui({
  position: "relative",
  display: "flex",
  alignItems: "center",
  width: "100%",
  minHeight: "4rem",
  padding: "0.5rem",
});

const navbarSide = (justify: string) =>
  ui({
    display: "inline-flex",
    alignItems: "center",
    justifyContent: justify,
    width: "50%",
  });

export const navbarStart = navbarSide("flex-start");
export const navbarEnd = navbarSide("flex-end");

// --- dropdown ---------------------------------------------------------------

/**
 * A menu that opens while focus is inside it: its first child is the
 * trigger (focusable), the element with `dropdownContent` the menu.
 */
export const dropdown = ui({
  position: "relative",
  display: "inline-block",
  "& > [tabindex]:first-child:focus": { outlineStyle: "none" },
  "&:focus-within > [tabindex]:first-child": { pointerEvents: "none" },
});

/** The menu of a `dropdown`, aligned to its end edge. */
export const dropdownContentEnd = ui({
  position: "absolute",
  zIndex: "999",
  insetInlineEnd: "0",
  transformOrigin: "top",
  "*:not(:focus-within) > &": { display: "none", opacity: "0", scale: "0.95" },
  ":focus-within > &": { opacity: "1", scale: "1" },
  "@media (prefers-reduced-motion: no-preference)": {
    transitionBehavior: "allow-discrete",
    transitionProperty: "opacity, scale, display, overlay",
    transitionDuration: "0.2s",
    transitionTimingFunction: "cubic-bezier(0.4, 0, 0.2, 1)",
  },
  "@starting-style": { opacity: "0", scale: "0.95" },
});
