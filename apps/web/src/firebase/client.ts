import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
  type AppCheck
} from "firebase/app-check";
import { getAI, GoogleAIBackend, type AI } from "firebase/ai";
import { appCheckDebugEnabled, readFirebaseConfig } from "./config";

declare global {
  interface Window {
    FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean | string;
  }
}

export interface FirebaseServices {
  app: FirebaseApp;
  appCheck: AppCheck;
  ai: AI;
}

let services: FirebaseServices | null = null;

export function initializeFirebaseServices(): FirebaseServices | null {
  if (services) return services;

  const config = readFirebaseConfig();
  if (!config?.appCheckSiteKey) return null;

  if (appCheckDebugEnabled()) {
    // Preserve an explicitly supplied local debug token. This lets automated
    // verification reuse a token registered by the developer without ever
    // placing it in source control or a production build.
    if (typeof window.FIREBASE_APPCHECK_DEBUG_TOKEN !== "string") {
      window.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
    }
  }

  const app = getApps().length ? getApp() : initializeApp(config);
  const appCheck = initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(config.appCheckSiteKey),
    isTokenAutoRefreshEnabled: true
  });
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  services = { app, appCheck, ai };
  return services;
}

export function firebaseConfigured(): boolean {
  return readFirebaseConfig()?.appCheckSiteKey !== undefined;
}
