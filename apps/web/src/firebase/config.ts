export interface FirebaseRuntimeConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId: string;
  appId: string;
  appCheckSiteKey?: string;
}

type RuntimeEnv = Record<string, string | boolean | undefined>;

export function readFirebaseConfig(env: RuntimeEnv = import.meta.env): FirebaseRuntimeConfig | null {
  const required = {
    apiKey: env.VITE_FIREBASE_API_KEY,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: env.VITE_FIREBASE_APP_ID
  };

  if (Object.values(required).some((value) => typeof value !== "string" || value.length === 0)) {
    return null;
  }

  const config: FirebaseRuntimeConfig = required as FirebaseRuntimeConfig;
  if (typeof env.VITE_FIREBASE_STORAGE_BUCKET === "string" && env.VITE_FIREBASE_STORAGE_BUCKET) {
    config.storageBucket = env.VITE_FIREBASE_STORAGE_BUCKET;
  }
  if (typeof env.VITE_FIREBASE_APPCHECK_SITE_KEY === "string" && env.VITE_FIREBASE_APPCHECK_SITE_KEY) {
    config.appCheckSiteKey = env.VITE_FIREBASE_APPCHECK_SITE_KEY;
  }
  return config;
}

export function appCheckDebugEnabled(env: RuntimeEnv = import.meta.env): boolean {
  return env.DEV === true && env.VITE_FIREBASE_APPCHECK_DEBUG === "true";
}
