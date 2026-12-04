export interface SpotifyUserProfile {
  id: string;
  display_name: string;
  email?: string;
  product?: string; // "premium" | "free" | "open"
  images?: Array<{ url: string }>;
}

export interface SpotifyAuthState {
  clientId: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // epoch ms
  user?: SpotifyUserProfile | null;
}

export interface SpotifyImage {
  url: string;
  width?: number;
  height?: number;
}

export interface SpotifyTrack {
  id: string;
  uri: string;
  name: string;
  artists: string[];
  albumName: string;
  albumArt: string;
  durationMs: number;
  externalUrl?: string;
  youtubeId?: string;
  source?: "youtube" | "spotify";
  pinned?: boolean;
}

export interface SpotifyPlaylist {
  id: string;
  uri: string;
  name: string;
  description?: string;
  imageUrl: string;
  trackCount: number;
  ownerName?: string;
}

export interface SpotifyDevice {
  id: string;
  name: string;
  type: string;
  is_active: boolean;
  volume_percent: number | null;
}

export interface SpotifyPlaybackSnapshot {
  isPlaying: boolean;
  track: SpotifyTrack | null;
  positionMs: number;
  durationMs: number;
  volumePercent: number;
  shuffleState: boolean;
  repeatState: "off" | "track" | "context";
  activeDeviceId: string | null;
  activeDeviceName: string | null;
  updatedAt: number;
}

export interface SpotifyAlbum {
  id: string;
  uri: string;
  name: string;
  artists: string[];
  imageUrl: string;
  releaseDate?: string;
  totalTracks?: number;
}

export interface SpotifyArtist {
  id: string;
  uri: string;
  name: string;
  imageUrl: string;
  genres: string[];
  followers?: number;
}

export interface SpotifyDJTurn {
  role: "user" | "dj";
  text: string;
  timestamp: number;
}

export type SpotifyDiscoveryRatio = "familiar" | "balanced" | "explorer";
export type SpotifyEnergyArc =
  | "auto"
  | "steady_focus"
  | "build_up"
  | "peak_hype"
  | "wind_down";

export interface SpotifyDJPreferences {
  discoveryRatio: SpotifyDiscoveryRatio;
  energyArc: SpotifyEnergyArc;
  antiRecencyEnabled: boolean;
  includeThrowbacks: boolean;
  useKiteContext: boolean;
  useSkipFeedback: boolean;
  radioBreakInterval?: number;
  deepProgressBreakEnabled?: boolean;
  deepProgressBreakEvery?: number;
  lastFmApiKey?: string;
  customPersonaNote?: string;
}

export const DEFAULT_SPOTIFY_DJ_PREFS: SpotifyDJPreferences = {
  discoveryRatio: "balanced",
  energyArc: "auto",
  antiRecencyEnabled: true,
  includeThrowbacks: true,
  useKiteContext: true,
  useSkipFeedback: true,
  radioBreakInterval: 3,
  deepProgressBreakEnabled: true,
  deepProgressBreakEvery: 3,
  lastFmApiKey: "",
  customPersonaNote: "",
};

export interface SpotifySessionFeedback {
  skipped: Array<{ name: string; artists: string }>;
  liked: Array<{ name: string; artists: string }>;
  completed: Array<{ name: string; artists: string }>;
}

export interface SpotifyPendingTransition {
  type: "play_tracks" | "play_playlist";
  uris?: string[];
  tracks?: SpotifyTrack[];
  contextUri?: string;
}

export type SpotifyDJVoice =
  | "Kite-DJ-ZeroShot"
  | "Kite-DJ-Voice2"
  | "Magpie-Multilingual.EN-US.Leo"
  | "Magpie-Multilingual.EN-US.Aria"
  | "Magpie-Multilingual.EN-US.Mia"
  | "Magpie-Multilingual.EN-US.Jason"
  | "Magpie-Multilingual.EN-US.Sofia";

export interface SpotifyDJResponse {
  success: boolean;
  action: string;
  message: string;
  tracksQueued?: SpotifyTrack[];
  nowPlaying?: SpotifyTrack | null;
  pendingTransition?: SpotifyPendingTransition | null;
  error?: string;
}

export interface SpotifyTasteDNA {
  favoriteArtists: string[];
  favoriteGenres: string[];
  dislikedGenres: string[];
  blockedArtists: string[];
  blockedTrackKeys: string[];
  lovedTracks: Array<{ name: string; artist: string; uri?: string }>;
  syncedFromSpotifyAt?: number;
  onboardingCompleted?: boolean;
}

export const DEFAULT_SPOTIFY_TASTE_DNA: SpotifyTasteDNA = {
  favoriteArtists: [],
  favoriteGenres: [],
  dislikedGenres: [],
  blockedArtists: [],
  blockedTrackKeys: [],
  lovedTracks: [],
  onboardingCompleted: false,
};

export interface SpotifyStationCard {
  id: string;
  title: string;
  subtitle: string;
  prompt: string;
  gradient: string;
  energyArc: SpotifyEnergyArc;
  custom?: boolean;
}
