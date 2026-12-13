import Constants from 'expo-constants';
import { Platform } from 'react-native';

// Where the backend runs.
//
// EXPO_PUBLIC_API_URL=auto (or not set): use the same computer that runs the Expo
// dev server, on EXPO_PUBLIC_API_PORT (default 8000). Changing Wi-Fi then needs no
// edit: on a phone this is the host Expo Go / the dev build loaded the app from,
// and on the web it is the page's own host.
//
// EXPO_PUBLIC_API_URL=https://...: always use that URL. Needed for production builds,
// which have no dev server to follow.
const setting = (process.env.EXPO_PUBLIC_API_URL ?? '').trim();
const port = process.env.EXPO_PUBLIC_API_PORT || '8000';

/** The dev server's host name or IP, or null when there is none (production build). */
function devServerHost(): string | null {
  if (Platform.OS === 'web') {
    return typeof window !== 'undefined' ? window.location.hostname || null : null;
  }
  // hostUri looks like "192.168.0.10:8081"; linkingUri like "exp://192.168.0.10:8081".
  // The docs do not fix the format, so strip any scheme and keep only the host.
  const uri = Constants.expoConfig?.hostUri || Constants.linkingUri || '';
  const host = uri.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').split(/[/:?#]/)[0];
  return host || null;
}

function resolveApiUrl(): string {
  if (setting && setting.toLowerCase() !== 'auto') return setting.replace(/\/$/, '');
  const host = devServerHost();
  if (host) return `http://${host}:${port}`;
  if (Platform.OS === 'web') return `http://localhost:${port}`; // server-side render of the web build
  throw new Error(
    'Cannot work out the backend address. Set EXPO_PUBLIC_API_URL in .env.local to your backend URL.',
  );
}

export const API_URL: string = resolveApiUrl();
export const WS_URL: string = API_URL.replace(/^http/, 'ws') + '/ws';
