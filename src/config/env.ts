/**
 * Centralized environment & API endpoint configuration for Iron Routine.
 *
 * - Production builds (`!__DEV__`, App Store, TestFlight, Google Play, signed APK)
 *   ALWAYS target `https://iron-routine-app.vercel.app` (`iron-routine-prod-db`).
 * - Development builds (`__DEV__`) target `https://iron-routine-git-dev-monorise-projects.vercel.app`
 *   (`iron-routine-dev-db`) by default unless `EXPO_PUBLIC_API_BASE_URL` is explicitly overridden.
 */

export type AppEnvironment = 'production' | 'development';

export const PROD_API_BASE_URL = 'https://iron-routine-app.vercel.app';
export const DEV_API_BASE_URL = 'https://iron-routine-git-dev-monorise-projects.vercel.app';

export const APP_STORE_URL = 'https://apps.apple.com/app/id6837838394';
export const APP_STORE_REVIEW_URL = 'https://apps.apple.com/app/id6837838394?action=write-review';
export const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.matique.ironroutine';

function resolveApiBaseUrl(): { env: AppEnvironment; baseUrl: string } {
  const explicitUrl = (process.env.EXPO_PUBLIC_API_BASE_URL || '').trim().replace(/\/+$/, '');
  const explicitEnv = (process.env.EXPO_PUBLIC_APP_ENV || '').trim().toLowerCase();

  if (explicitUrl.startsWith('https://') || explicitUrl.startsWith('http://')) {
    return {
      env: explicitEnv === 'development' || explicitUrl.includes('-git-dev-') ? 'development' : 'production',
      baseUrl: explicitUrl,
    };
  }

  if (typeof __DEV__ !== 'undefined' && __DEV__) {
    return {
      env: 'development',
      baseUrl: DEV_API_BASE_URL,
    };
  }

  return {
    env: 'production',
    baseUrl: PROD_API_BASE_URL,
  };
}

const resolved = resolveApiBaseUrl();

export const APP_ENV: AppEnvironment = resolved.env;
export const API_BASE_URL: string = resolved.baseUrl;
export const CLOUD_API_BASE: string = `${API_BASE_URL}/api/cloud`;
export const SOCIAL_API_URL: string = `${API_BASE_URL}/api/social`;
export const ALEXA_API_URL: string = `${API_BASE_URL}/api/alexa`;
export const INVITE_BASE_URL: string = `${API_BASE_URL}/invite`;
