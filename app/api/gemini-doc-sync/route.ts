import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const maxDuration = 20;

const ALLOWED_HOSTS = new Set([
  "script.google.com",
  "script.googleusercontent.com",
]);

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const webhookUrl = String(body?.webhookUrl || "").trim();
    const secret = String(body?.secret || "").trim();
    const content = String(body?.content || "");

    if (!webhookUrl) {
      return NextResponse.json(
        { ok: false, error: "Missing Google Apps Script webhook URL." },
        { status: 400 }
      );
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(webhookUrl);
    } catch {
      return NextResponse.json(
        { ok: false, error: "Invalid webhook URL format." },
        { status: 400 }
      );
    }

    if (
      parsedUrl.protocol !== "https:" ||
      !ALLOWED_HOSTS.has(parsedUrl.hostname)
    ) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Webhook URL must be an https://script.google.com/macros/s/.../exec Apps Script URL.",
        },
        { status: 400 }
      );
    }

    const upstream = await fetch(parsedUrl.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "text/plain;charset=utf-8",
      },
      body: JSON.stringify({
        secret,
        content,
      }),
      redirect: "follow",
    });

    const rawText = await upstream.text();
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }

    if (!upstream.ok || !parsed || parsed.ok !== true) {
      const hint =
        rawText.includes("accounts.google.com") || rawText.includes("ServiceLogin")
          ? "Apps Script deployment is private — re-deploy with 'Who has access: Anyone' (your secret token protects it)."
          : String(parsed?.error || `Apps Script returned HTTP ${upstream.status}`);
      return NextResponse.json({ ok: false, error: hint }, { status: 502 });
    }

    return NextResponse.json({
      ok: true,
      docTitle: String(parsed.docTitle || "Kite Live Context"),
      updatedAt: String(parsed.updatedAt || new Date().toISOString()),
      charCount: Number(parsed.charCount || content.length),
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to sync Google Doc.",
      },
      { status: 500 }
    );
  }
}
