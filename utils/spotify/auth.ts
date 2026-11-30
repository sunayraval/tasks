import type { SpotifyAuthState, SpotifyUserProfile } from "@/types/spotify";

export const SPOTIFY_AUTH_STORAGE_KEY = "kite_spotify_auth_v1";
const SPOTIFY_PKCE_VERIFIER_KEY = "kite_spotify_pkce_verifier_v1";
const SPOTIFY_PKCE_CLIENT_ID_KEY = "kite_spotify_pkce_client_id_v1";
const SPOTIFY_PKCE_STATE_KEY = "kite_spotify_pkce_state_v1";

export const SPOTIFY_SCOPES = [
  "streaming",
  "user-read-email",
  "user-read-private",
  "user-read-playback-state",
  "user-modify-playback-state",
  "user-read-currently-playing",
  "user-library-read",
  "user-library-modify",
  "playlist-read-private",
  "playlist-read-collaborative",
  "playlist-modify-private",
  "playlist-modify-public",
  "user-top-read",
  "user-read-recently-played",
].join(" ");

export function getSpotifyRedirectUri(): string {
  if (typeof window === "undefined") {
    return "http://127.0.0.1:3000/?tab=player&spotify_callback=1";
  }
  return `${window.location.origin}/?tab=player&spotify_callback=1`;
}

function generateRandomString(length: number): string {
  const possible =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";
  const values = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(values, (v) => possible[v % possible.length]).join("");
}

async function sha256Base64Url(plain: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(plain);
  const digest = await crypto.subtle.digest("SHA-256", data);
  const bytes = Array.from(new Uint8Array(digest));
  const binary = String.fromCharCode(...bytes);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

export async function startSpotifyPKCELogin(clientId: string): Promise<void> {
  const cleanId = clientId.trim();
  if (!cleanId) throw new Error("Please enter your Spotify Client ID first.");

  const verifier = generateRandomString(64);
  const challenge = await sha256Base64Url(verifier);
  const state = generateRandomString(24);
  const redirectUri = getSpotifyRedirectUri();

  sessionStorage.setItem(SPOTIFY_PKCE_VERIFIER_KEY, verifier);
  sessionStorage.setItem(SPOTIFY_PKCE_CLIENT_ID_KEY, cleanId);
  sessionStorage.setItem(SPOTIFY_PKCE_STATE_KEY, state);

  const params = new URLSearchParams({
    client_id: cleanId,
    response_type: "code",
    redirect_uri: redirectUri,
    code_challenge_method: "S256",
    code_challenge: challenge,
    scope: SPOTIFY_SCOPES,
    state,
    show_dialog: "true",
  });

  window.location.href = `https://accounts.spotify.com/authorize?${params.toString()}`;
}

export async function completeSpotifyPKCECallback(
  code: string,
  returnedState: string | null
): Promise<SpotifyAuthState> {
  const expectedState = sessionStorage.getItem(SPOTIFY_PKCE_STATE_KEY);
  const verifier = sessionStorage.getItem(SPOTIFY_PKCE_VERIFIER_KEY);
  const clientId = sessionStorage.getItem(SPOTIFY_PKCE_CLIENT_ID_KEY);

  if (!verifier || !clientId) {
    throw new Error(
      "Spotify PKCE session expired. Please click Connect Spotify again."
    );
  }
  if (expectedState && returnedState && expectedState !== returnedState) {
    throw new Error("Spotify OAuth state mismatch. Please try again.");
  }

  const redirectUri = getSpotifyRedirectUri();
  const tokenRes = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    }),
  });

  const data = await tokenRes.json();
  if (!tokenRes.ok || !data.access_token) {
    throw new Error(
      data.error_description || data.error || "Spotify token exchange failed."
    );
  }

  sessionStorage.removeItem(SPOTIFY_PKCE_VERIFIER_KEY);
  sessionStorage.removeItem(SPOTIFY_PKCE_STATE_KEY);

  let user: SpotifyUserProfile | null = null;
  try {
    const meRes = await fetch("https://api.spotify.com/v1/me", {
      headers: { Authorization: `Bearer ${data.access_token}` },
    });
    if (meRes.ok) {
      user = await meRes.json();
    }
  } catch {}

  const authState: SpotifyAuthState = {
    clientId,
    accessToken: data.access_token,
    refreshToken: data.refresh_token || "",
    expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
    user,
  };

  saveSpotifyAuthState(authState);
  return authState;
}

export async function refreshSpotifyToken(
  auth: SpotifyAuthState
): Promise<SpotifyAuthState> {
  if (!auth.refreshToken || !auth.clientId) return auth;

  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: auth.clientId,
      grant_type: "refresh_token",
      refresh_token: auth.refreshToken,
    }),
  });

  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(
      data.error_description || data.error || "Spotify token refresh failed"
    );
  }

  const next: SpotifyAuthState = {
    ...auth,
    accessToken: data.access_token,
    refreshToken: data.refresh_token || auth.refreshToken,
    expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
  };
  saveSpotifyAuthState(next);
  return next;
}

export function loadSpotifyAuthState(): SpotifyAuthState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(SPOTIFY_AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SpotifyAuthState;
    if (parsed && parsed.clientId && parsed.accessToken) return parsed;
    return null;
  } catch {
    return null;
  }
}

export function saveSpotifyAuthState(state: SpotifyAuthState | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!state) {
      localStorage.removeItem(SPOTIFY_AUTH_STORAGE_KEY);
    } else {
      localStorage.setItem(SPOTIFY_AUTH_STORAGE_KEY, JSON.stringify(state));
    }
  } catch {}
}
