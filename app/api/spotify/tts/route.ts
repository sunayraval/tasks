import { NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";

export const maxDuration = 30;
export const runtime = "nodejs";

// Official NVIDIA Cloud Functions (NVCF) endpoint for Magpie-TTS Multilingual
const NVIDIA_MAGPIE_MULTILINGUAL_ENDPOINTS = [
  "https://877104f7-e885-42b9-8de8-f6e4c6303969.invocation.api.nvcf.nvidia.com/v1/audio/synthesize",
  "https://integrate.api.nvidia.com/v1/audio/synthesize",
];

const PRESET_VOICES = new Set([
  "Magpie-Multilingual.EN-US.Leo",
  "Magpie-Multilingual.EN-US.Aria",
  "Magpie-Multilingual.EN-US.Mia",
  "Magpie-Multilingual.EN-US.Jason",
  "Magpie-Multilingual.EN-US.Sofia",
]);

let cachedZeroShotWav: Buffer | null = null;

async function getKiteZeroShotReferenceWav(): Promise<Buffer | null> {
  if (cachedZeroShotWav) return cachedZeroShotWav;
  try {
    const wavPath = path.join(
      process.cwd(),
      "public",
      "audio",
      "kite-dj-voice.wav"
    );
    cachedZeroShotWav = await fs.readFile(wavPath);
    return cachedZeroShotWav;
  } catch (err) {
    console.warn("[Kite TTS] Could not read public/audio/kite-dj-voice.wav:", err);
    return null;
  }
}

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
    const requestedVoice = String(body.voice || "Kite-DJ-ZeroShot").trim();
    const customApiKey = String(body.nvidiaApiKey || "").trim();

    if (!text) {
      return NextResponse.json({ error: "Empty TTS text" }, { status: 400 });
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

    // ─── TIER 1: NVIDIA NIM Magpie-TTS-Zeroshot using permanent Kite DJ reference clip ───
    if (requestedVoice === "Kite-DJ-ZeroShot") {
      const refWav = await getKiteZeroShotReferenceWav();
      if (refWav && refWav.byteLength > 1000) {
        const zeroShotEndpoints: string[] = [];
        const customUrl = (process.env.NVIDIA_ZEROSHOT_TTS_URL || "").trim();
        const zeroShotFnId = (
          process.env.NVIDIA_ZEROSHOT_FUNCTION_ID || ""
        ).trim();

        if (customUrl) {
          zeroShotEndpoints.push(customUrl);
        }
        if (zeroShotFnId) {
          zeroShotEndpoints.push(
            `https://${zeroShotFnId}.invocation.api.nvcf.nvidia.com/v1/audio/synthesize`
          );
        }
        // Also attempt standard Magpie NVCF + integrate endpoints with audio_prompt
        zeroShotEndpoints.push(...NVIDIA_MAGPIE_MULTILINGUAL_ENDPOINTS);

        for (const endpoint of zeroShotEndpoints) {
          try {
            const form = new FormData();
            form.append("text", text);
            form.append("language", "en-US");
            form.append("voice", "Magpie-ZeroShot-Multilingual");
            form.append("prompt_quality", "24");
            form.append("encoding", "LINEAR_PCM");
            form.append("sample_rate_hz", "22050");
            form.append(
              "audio_prompt",
              new Blob([new Uint8Array(refWav)], { type: "audio/wav" }),
              "kite-dj-voice.wav"
            );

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
              return new Response(upstream.body, {
                status: 200,
                headers: {
                  "Content-Type": contentType.includes("audio")
                    ? contentType
                    : "audio/wav",
                  "Cache-Control": "no-store",
                  "X-Kite-TTS-Provider": "nvidia-magpie-zeroshot",
                },
              });
            }

            lastStatus = upstream.status;
            lastErrorText = await upstream.text().catch(() => "Upstream error");
          } catch (err) {
            lastErrorText =
              err instanceof Error
                ? err.message
                : "Network error calling NIM Zero-Shot TTS";
          }
        }
      }
    }

    // ─── TIER 2: NVIDIA NIM Magpie-TTS-Multilingual preset (guaranteed fallback) ───
    const fallbackPresetVoice = PRESET_VOICES.has(requestedVoice)
      ? requestedVoice
      : "Magpie-Multilingual.EN-US.Leo";

    for (const endpoint of NVIDIA_MAGPIE_MULTILINGUAL_ENDPOINTS) {
      try {
        const form = new FormData();
        form.append("text", text);
        form.append("language", "en-US");
        form.append("voice", fallbackPresetVoice);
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
          return new Response(upstream.body, {
            status: 200,
            headers: {
              "Content-Type": contentType.includes("audio")
                ? contentType
                : "audio/wav",
              "Cache-Control": "no-store",
              "X-Kite-TTS-Provider": "nvidia-magpie-multilingual",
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
      {
        error: `NVIDIA NIM TTS error (${lastStatus}): ${lastErrorText.slice(0, 200)}`,
      },
      { status: 502 }
    );
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "TTS error" },
      { status: 500 }
    );
  }
}
