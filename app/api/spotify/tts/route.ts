import { NextResponse } from "next/server";

export const maxDuration = 30;

// Official NVIDIA Cloud Functions (NVCF) endpoint for Magpie-TTS Multilingual
const NVIDIA_MAGPIE_TTS_ENDPOINTS = [
  "https://877104f7-e885-42b9-8de8-f6e4c6303969.invocation.api.nvcf.nvidia.com/v1/audio/synthesize",
  "https://integrate.api.nvidia.com/v1/audio/synthesize",
];

const ALLOWED_VOICES = new Set([
  "Magpie-Multilingual.EN-US.Leo",
  "Magpie-Multilingual.EN-US.Aria",
  "Magpie-Multilingual.EN-US.Mia",
  "Magpie-Multilingual.EN-US.Jason",
  "Magpie-Multilingual.EN-US.Sofia",
]);

function cleanSpeechText(raw: string): string {
  return raw
    .replace(/[*_`~#]+/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, "")
    .replace(/[\u2600-\u27BF]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 420);
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const rawText = String(body.text || "").trim();
    const text = cleanSpeechText(rawText);
    const requestedVoice = String(
      body.voice || "Magpie-Multilingual.EN-US.Leo"
    ).trim();
    const voice = ALLOWED_VOICES.has(requestedVoice)
      ? requestedVoice
      : "Magpie-Multilingual.EN-US.Leo";
    const customApiKey = String(body.nvidiaApiKey || "").trim();

    if (!text) {
      return NextResponse.json(
        { error: "Empty TTS text" },
        { status: 400 }
      );
    }

    const nvidiaKey =
      (customApiKey.startsWith("nvapi-") ? customApiKey : "") ||
      (process.env.NVIDIA_API_KEY || "").trim();

    if (!nvidiaKey || !nvidiaKey.startsWith("nvapi-")) {
      return NextResponse.json(
        { error: "Missing NVIDIA NIM API key for TTS." },
        { status: 400 }
      );
    }

    let lastStatus = 500;
    let lastErrorText = "NVIDIA NIM TTS failed";

    for (const endpoint of NVIDIA_MAGPIE_TTS_ENDPOINTS) {
      try {
        const form = new FormData();
        form.append("text", text);
        form.append("language", "en-US");
        form.append("voice", voice);
        form.append("encoding", "LINEAR_PCM");
        form.append("sample_rate_hz", "22050");

        const upstream = await fetch(endpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${nvidiaKey}`,
            Accept: "audio/wav, audio/*, */*",
          },
          body: form,
          signal: AbortSignal.timeout(15000),
        });

        if (upstream.ok && upstream.body) {
          const contentType =
            upstream.headers.get("content-type") || "audio/wav";
          // Stream the NVIDIA NIM TTS audio bytes directly to the browser
          return new Response(upstream.body, {
            status: 200,
            headers: {
              "Content-Type": contentType.includes("audio")
                ? contentType
                : "audio/wav",
              "Cache-Control": "no-store",
              "X-Kite-TTS-Provider": "nvidia-nim-magpie",
            },
          });
        }

        lastStatus = upstream.status;
        lastErrorText = await upstream.text().catch(() => "Upstream error");
      } catch (err) {
        lastErrorText =
          err instanceof Error ? err.message : "Network error calling NIM TTS";
      }
    }

    return NextResponse.json(
      { error: `NVIDIA NIM TTS error (${lastStatus}): ${lastErrorText.slice(0, 200)}` },
      { status: 502 }
    );
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "TTS error" },
      { status: 500 }
    );
  }
}
