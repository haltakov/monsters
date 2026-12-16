import hosted from "./hosted.json";

export const DEFAULT_API_URL = "http://localhost:3101";

export function getApiBaseUrl() {
  return process.env.NODE_ENV === "production" ? hosted.api : DEFAULT_API_URL;
}

/**
 * Socket.IO connects to the API origin itself; the `https:` → `wss:` upgrade is
 * handled by Socket.IO once the origin scheme is correct.
 */
export function getSocketUrl(apiBaseUrl = getApiBaseUrl()) {
  try {
    const url = new URL(apiBaseUrl);
    return url.origin;
  } catch {
    return apiBaseUrl;
  }
}

export const GUEST_TOKEN_STORAGE_KEY = "monsters.guestToken";
