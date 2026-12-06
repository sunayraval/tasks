import { NextResponse } from "next/server";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const topic = String(body.topic || "").trim().replace(/^\/+/, "");
    const serverUrl = String(body.serverUrl || "https://ntfy.sh")
      .trim()
      .replace(/\/+$/, "");
    const title = String(body.title || "Kite Morning Brief").trim();
    const message = String(body.message || "").trim();
    const priority = body.priority === "high" ? "high" : "default";
    const appOrigin = String(body.appOrigin || "").trim();

    if (!topic) {
      return NextResponse.json(
        { error: "Enter an ntfy topic name first." },
        { status: 400 }
      );
    }
    if (!message) {
      return NextResponse.json(
        { error: "Brief message cannot be empty." },
        { status: 400 }
      );
    }

    const endpoint = `${serverUrl}/${encodeURIComponent(topic)}`;
    const headers: Record<string, string> = {
      Title: title,
      Priority: priority,
      Tags: "kite,calendar,sparkles",
    };

    if (appOrigin.startsWith("http")) {
      headers.Actions = `view, Open Kite, ${appOrigin}`;
      headers.Click = appOrigin;
    }

    const upstream = await fetch(endpoint, {
      method: "POST",
      headers,
      body: message,
    });

    if (!upstream.ok) {
      const errText = await upstream.text().catch(() => "ntfy error");
      return NextResponse.json(
        { error: `ntfy returned ${upstream.status}: ${errText.slice(0, 160)}` },
        { status: 502 }
      );
    }

    return NextResponse.json({ success: true, endpoint });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to send ntfy notification.",
      },
      { status: 500 }
    );
  }
}
