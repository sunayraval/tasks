import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import {
  DEFAULT_WORKSPACE_CONFIG,
  NtfyBriefSettings,
  TaskItem,
  WorkspaceConfig,
} from "@/types/taskit";
import {
  buildMorningBriefPayload,
  getMinutesInTimezone,
  getTodayYmdInTimezone,
} from "@/utils/dailyBrief";
import { parseTimeToMinutes } from "@/utils/myDayUtils";

export const dynamic = "force-dynamic";

async function handleCron(request: Request) {
  const cronSecret = (process.env.CRON_SECRET || "").trim();
  if (cronSecret) {
    const auth = request.headers.get("authorization") || "";
    const url = new URL(request.url);
    const querySecret = url.searchParams.get("secret") || "";
    if (auth !== `Bearer ${cronSecret}` && querySecret !== cronSecret) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();

  if (!supabaseUrl || !serviceKey) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY for background cron.",
      },
      { status: 500 }
    );
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: profiles, error: profErr } = await admin
    .from("profiles")
    .select("id, custom_theme_json");

  if (profErr) {
    return NextResponse.json({ error: profErr.message }, { status: 500 });
  }

  const now = new Date();
  const url = new URL(request.url);
  const forceAll = url.searchParams.get("force") === "1";
  const appOrigin = (process.env.NEXT_PUBLIC_SITE_URL || url.origin || "").trim();

  let sentCount = 0;
  let checkedCount = 0;
  const errors: string[] = [];

  for (const prof of profiles || []) {
    const rawTheme = (prof.custom_theme_json || {}) as Partial<WorkspaceConfig>;
    const ntfy = rawTheme.ntfySettings as NtfyBriefSettings | undefined;
    if (!ntfy?.enabled || !ntfy.topic?.trim()) continue;

    checkedCount++;
    const tz = ntfy.timezone || "America/New_York";
    const todayLocal = getTodayYmdInTimezone(tz, now);

    if (!forceAll && ntfy.lastSentDate === todayLocal) {
      continue;
    }

    const nowMin = getMinutesInTimezone(tz, now);
    const targetMin = parseTimeToMinutes(ntfy.briefTime || "08:00");
    // Fire if current local time is within [targetMin, targetMin + 25m] (works with 15-30m cron)
    if (!forceAll && (nowMin < targetMin || nowMin > targetMin + 25)) {
      continue;
    }

    const { data: userTasks } = await admin
      .from("tasks")
      .select("*")
      .eq("user_id", prof.id);

    const mergedConfig: WorkspaceConfig = {
      ...DEFAULT_WORKSPACE_CONFIG,
      ...rawTheme,
    };

    const payload = buildMorningBriefPayload({
      tasks: (userTasks || []) as TaskItem[],
      workspaceConfig: mergedConfig,
      settings: ntfy,
      now,
    });

    const serverUrl = (ntfy.serverUrl || "https://ntfy.sh")
      .trim()
      .replace(/\/+$/, "");
    const topic = ntfy.topic.trim().replace(/^\/+/, "");
    const endpoint = `${serverUrl}/${encodeURIComponent(topic)}`;

    try {
      const headers: Record<string, string> = {
        Title: payload.title,
        Priority: payload.priority,
        Tags: "kite,calendar,sparkles",
      };
      if (appOrigin.startsWith("http")) {
        headers.Actions = `view, Open Kite, ${appOrigin}`;
        headers.Click = appOrigin;
      }

      const res = await fetch(endpoint, {
        method: "POST",
        headers,
        body: payload.message,
      });

      if (!res.ok) {
        errors.push(`${prof.id}: ntfy ${res.status}`);
        continue;
      }

      sentCount++;
      await admin
        .from("profiles")
        .update({
          custom_theme_json: {
            ...rawTheme,
            ntfySettings: {
              ...ntfy,
              lastSentDate: todayLocal,
            },
          },
        })
        .eq("id", prof.id);
    } catch (e) {
      errors.push(`${prof.id}: ${e instanceof Error ? e.message : "send failed"}`);
    }
  }

  return NextResponse.json({
    ok: true,
    checkedCount,
    sentCount,
    errors,
  });
}

export async function GET(request: Request) {
  return handleCron(request);
}

export async function POST(request: Request) {
  return handleCron(request);
}
