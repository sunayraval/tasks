import { NextResponse } from "next/server";
import { searchYouTubeMusic } from "@/utils/music/youtube";

export const maxDuration = 15;

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const q = (searchParams.get("q") || "").trim();
    const limit = Math.min(20, Math.max(1, Number(searchParams.get("limit")) || 12));
    if (!q) {
      return NextResponse.json({ tracks: [] });
    }
    const tracks = await searchYouTubeMusic(q, limit);
    return NextResponse.json({ tracks });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        tracks: [],
        error: err instanceof Error ? err.message : "Search failed",
      },
      { status: 500 }
    );
  }
}
