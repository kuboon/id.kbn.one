/**
 * The instances this codebase runs as. Each is a Worker of its own (see
 * `cloudflare.config.ts`), told which one it is by the `SITE` env value.
 *
 * What differs between them on screen lives here, in code, per site: the
 * names below, and a landing page of its own (`<site>/landing.tsx`, chosen in
 * `controllers/home.tsx`). Everything else — sign-in, OAuth, the account
 * page — is shared.
 */

export const SITES = {
  kbn: {
    /** The product name: page titles, the header, headings, the manifest. */
    name: "kbn.one ID",
    /** The short form: PWA short_name, notification titles. */
    shortName: "kbn.one",
  },
  urako: {
    name: "urako.jp ID",
    shortName: "urako.jp",
  },
} as const;

export type SiteId = keyof typeof SITES;

/** `SITE`'s value as a site; unset is `kbn`, anything unknown is an error. */
export const resolveSiteId = (value: string | undefined): SiteId => {
  const id = value?.trim() || "kbn";
  if (!(id in SITES)) {
    throw new Error(
      `unknown SITE ${id}; expected one of ${Object.keys(SITES).join(", ")}`,
    );
  }
  return id as SiteId;
};
