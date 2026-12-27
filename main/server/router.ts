/**
 * Reference app server — Remix v3 fetch-router + DPoP session middleware.
 *
 * Three layers:
 *   - root: errorHandler / cors / staticFiles, applied to every route
 *   - auth: dpop. Passkey + raw session ops; touches DpopSession directly.
 *   - userApi: dpop + requireUser. Routes consume `context.get(User)` only.
 */

import { createRouter } from "@remix-run/fetch-router";

import {
  accountDeleteAction,
  accountUpdateAction,
} from "./controllers/account.ts";
import { authorizeAction } from "./controllers/authorize.tsx";
import { bindSessionAction } from "./controllers/bind-session.ts";
import { credentialsController } from "./controllers/credentials.ts";
import { docsAction } from "./controllers/docs.tsx";
import { submitFeedbackAction } from "./controllers/feedback.ts";
import { googleController } from "./controllers/google.ts";
import { homeAction } from "./controllers/home.tsx";
import { jwksAction } from "./controllers/jwks.ts";
import { manifestAction } from "./controllers/manifest.ts";
import { meAction } from "./controllers/me.tsx";
import { oauthController } from "./controllers/oauth.ts";
import {
  oauthApproveAction,
  oauthAuthorizeAction,
} from "./controllers/oauth-authorize.tsx";
import { pushController } from "./controllers/push.ts";
import { rpPushController } from "./controllers/rp-push.ts";
import { sessionAction, sessionLogoutAction } from "./controllers/session.ts";
import { userinfoAction } from "./controllers/userinfo.ts";
import { webauthnController } from "./lib/webauthn/controller.ts";
import { routes } from "./routes.ts";
import {
  authMiddleware,
  corsMiddlewares,
  middleware,
  rpApiMiddleware,
  userApiMiddleware,
} from "#server/middlewares.ts";
import { googleOAuth } from "#server/config.ts";

const router = createRouter({ middleware });

// HTML pages — root middleware only.
router.get(routes.home, homeAction);
router.get(routes.me, meAction);
router.get(routes.authorize, authorizeAction);
router.get(routes.docs, docsAction);
router.get(routes.manifest, manifestAction);
router.get(routes.jwks, jwksAction);

// OAuth AS — public endpoints (root middleware only).
router.get(routes.oauthMetadata, oauthController.metadata);
router.get(routes.openidConfiguration, oauthController.openidConfiguration);
router.map(routes.oauth, {
  middleware: [],
  actions: {
    authorize: oauthAuthorizeAction,
    token: oauthController.token,
    userinfo: userinfoAction,
    userinfoPost: userinfoAction,
    register: oauthController.register,
  },
});

// auth: layer — DPoP-bound passkey + raw session ops.
// A controller's `actions` only covers route leaves, so nested route groups
// (webauthn, credentials, push) are mapped with their own `router.map` call
// carrying the same layer middleware.
router.map(routes.auth.webauthn, {
  middleware: authMiddleware,
  ...webauthnController,
});

// Google sign-in — only when GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are
// set. Unmapped, both paths fall through to the router's 404.
if (googleOAuth) {
  router.post(routes.auth.googleStart, {
    middleware: authMiddleware,
    handler: googleController.start,
  });
  router.get(routes.googleCallback, googleController.callback);
  router.post(routes.googleTransfer, googleController.transfer);
  router.map(routes.userApi.google, {
    middleware: userApiMiddleware,
    actions: {
      status: googleController.status,
      link: googleController.link,
      unlink: googleController.unlink,
    },
  });
}

// userApi: layer — authenticated user APIs (User in context).
router.map(routes.userApi, {
  middleware: userApiMiddleware,
  actions: {
    bindSession: bindSessionAction,
    accountUpdate: accountUpdateAction,
    accountDelete: accountDeleteAction,
    oauthApprove: oauthApproveAction,
  },
});
router.map(routes.userApi.credentials, {
  middleware: userApiMiddleware,
  ...credentialsController,
});

// rpApi: layer — server-to-server (private_key_jwt). RpClient in context.
router.map(routes.rpApi, {
  middleware: rpApiMiddleware,
  actions: {
    sendNotification: rpPushController.sendNotification,
  },
});

router.map(routes.cors, {
  middleware: corsMiddlewares,
  actions: {
    session: sessionAction,
    sessionLogout: sessionLogoutAction,
    feedback: submitFeedbackAction,
  },
});
router.map(routes.cors.push, {
  middleware: corsMiddlewares,
  ...pushController,
});

export default router;
