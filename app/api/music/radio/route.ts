import { NextResponse } from "next/server";
import {
  extractYouTubeVideoId,
  getYouTubeMusicRadio,
  resolveQueryToYouTubeTrack,
} from "@/utils/music/youtube";

export const maxDuration = 15;

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const rawId = String(body.videoId || body.uri || "").trim();
    const title = String(body.title || "").trim();
    const artist = String(body.artist || "").trim();
    const limit = Math.min(25, Math.max(1, Number(body.limit) || 12));

    let videoId = extractYouTubeVideoId(rawId);
    if (!videoId && title) {
      const resolved = await resolveQueryToYouTubeTrack(title, artist);
      videoId = resolved?.youtubeId || null;
    }

    if (!videoId) {
      return NextResponse.json({ tracks: [], videoId: null });
    }

    const tracks = await getYouTubeMusicRadio(videoId, limit);
    return NextResponse.json({ videoId, tracks });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        tracks: [],
        error: err instanceof Error ? err.message : "Radio lookup failed",
      },
      { status: 500 }
    );
  }
}
