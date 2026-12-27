import { del, get, patch, post, route } from "@remix-run/fetch-router/routes";
import webauthnRoute from "./lib/webauthn/routes.ts";

export const routes = route({
  // Pages (HTML, no DPoP).
  home: get("/"),
  me: get("/me"),
  authorize: get("/authorize"),
  // The reference for RP developers.
  docs: get("/docs"),
  // The PWA manifest; carries the instance's name, so not a static file.
  manifest: get("/manifest.json"),

  // Public JWKS for verifiers (RFC 7517). No DPoP, no auth.
  jwks: get("/.well-known/jwks.json"),

  // OAuth 2.1 Authorization Server for MCP clients and OpenID Connect
  // sign-in. Public (no DPoP).
  oauthMetadata: get("/.well-known/oauth-authorization-server"),
  // The same server, as OpenID Connect Discovery 1.0 metadata.
  openidConfiguration: get("/.well-known/openid-configuration"),
  oauth: route("oauth", {
    authorize: get("/authorize"),
    token: post("/token"),
    // OpenID Connect UserInfo; the spec wants both methods.
    userinfo: get("/userinfo"),
    userinfoPost: post("/userinfo"),
    // Dynamic Client Registration (RFC 7591).
    register: post("/register"),
  }),

  // `auth:` — DPoP-bound passkey + raw session ops. Logical grouping only;
  // each URL stays at its original path because `route(defs)` uses the "/"
  // base.
  auth: route({
    webauthn: route("webauthn", webauthnRoute),
    // Google sign-in, only mapped when it is configured (see router.ts).
    googleStart: post("/google/start"),
  }),
  // Google redirects the browser here: a navigation, so no DPoP proof.
  googleCallback: get("/google/callback"),
  // The confirmation page's form: a navigation as well.
  googleTransfer: post("/google/transfer"),

  // `userApi:` — operations that require a signed-in user. Routes here see
  // `context.get(User)` (id + logout()) instead of touching DPoP directly.
  userApi: route({
    bindSession: post("/bind_session"),
    accountUpdate: patch("/account"),
    accountDelete: del("/account"),
    // OAuth consent approval — needs a DPoP-bound signed-in user.
    oauthApprove: post("/oauth/authorize/approve"),

    // Google link management; only mapped when Google sign-in is configured.
    google: route("google", {
      status: get("/"),
      link: post("/link"),
      unlink: del("/"),
    }),

    credentials: route("credentials", {
      list: get("/"),
      update: patch("/:credentialId"),
      delete: del("/:credentialId"),
    }),
  }),
  // `rpApi:` — server-to-server endpoints authenticated by a `private_key_jwt`
  // client assertion (no browser / DPoP, no CORS). A registered RP may push to
  // any user.
  rpApi: route("rp", {
    sendNotification: post("/notifications"),
  }),

  cors: route({
    session: get("/session"),
    sessionLogout: post("/session/logout"),

    // A bug report or request from a signed-in user on an RP's page. Stored
    // and announced to the IdP's owners; never shown back to RPs.
    feedback: post("/feedback"),

    // All push endpoints are CORS-enabled so RP frontends on different
    // origins can read the VAPID public key and manage subscriptions for
    // the signed-in user. Actually sending notifications is always
    // server-initiated via `rpApi:` (`POST /rp/notifications`).
    push: route("push", {
      vapidKey: get("/vapid-key"),
      listSubscriptions: get("/subscriptions"),
      upsertSubscription: post("/subscriptions"),
      updateSubscription: patch("/subscriptions/:id"),
      deleteSubscription: del("/subscriptions/:id"),
      testNotification: post("/notifications/test"),
    }),
  }),
});
