import { NextResponse } from "next/server";
import {
  fetchCanvasLiveSnapshot,
  type CanvasSyncedAssignment,
} from "@/utils/canvasServerSync";

export const dynamic = "force-dynamic";
export type { CanvasSyncedAssignment };

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      action?: string;
      baseUrl?: string;
      accessToken?: string;
      courseId?: number;
      includeOverdue?: boolean;
      pastDays?: number;
      futureDays?: number;
      clientDate?: string;
    };

    const snap = await fetchCanvasLiveSnapshot({
      baseUrl: body.baseUrl || "",
      accessToken: body.accessToken || "",
      includeOverdue: Boolean(body.includeOverdue),
      pastDays: body.pastDays,
      futureDays: body.futureDays,
      clientDate: body.clientDate,
    });

    if (!snap.ok) {
      return NextResponse.json({ error: snap.error }, { status: snap.status });
    }

    return NextResponse.json({
      ok: true,
      courses: snap.courses,
      assignments: snap.assignments,
      announcements: snap.announcements,
      syncedAt: snap.syncedAt,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to sync with Canvas REST API.",
      },
      { status: 500 }
    );
  }
}
