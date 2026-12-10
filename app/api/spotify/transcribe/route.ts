import { NextResponse } from "next/server";
import { generateText } from "ai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";

export const maxDuration = 20;

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const audioBase64 = String(body.audioBase64 || "").trim();
    const mimeType = String(body.mimeType || "audio/webm").trim();
    const customApiKey = String(body.customApiKey || "").trim();

    if (!audioBase64) {
      return NextResponse.json(
        { success: false, error: "No audio captured." },
        { status: 400 }
      );
    }

    const geminiKey =
      (customApiKey.startsWith("AIza") ? customApiKey : "") ||
      process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
      process.env.GEMINI_API_KEY ||
      "";

    if (!geminiKey || geminiKey.length < 15) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Browser Web Speech failed and no Gemini API key is set for audio fallback. Use Chrome/Edge or add a Gemini key in Settings.",
        },
        { status: 400 }
      );
    }

    const google = createGoogleGenerativeAI({ apiKey: geminiKey });
    const res = await generateText({
      model: google("gemini-3.5-flash-lite"),
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: "Transcribe the spoken music/DJ command in this audio clip accurately. Return ONLY the plain spoken text with no quotes, no commentary, and no extra words. If nothing was spoken, return empty string.",
            },
            {
              type: "file",
              data: Buffer.from(audioBase64, "base64"),
              mimeType: mimeType.split(";")[0] || "audio/webm",
            },
          ],
        },
      ],
      temperature: 0,
      maxTokens: 120,
      abortSignal: AbortSignal.timeout(10000),
    });

    const transcript = (res.text || "").trim().replace(/^["']|["']$/g, "");
    return NextResponse.json({
      success: true,
      transcript,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Audio transcription failed.",
      },
      { status: 500 }
    );
  }
}
