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

    const fishKey = (process.env.FISH_AUDIO_API_KEY || "").trim();
    const fishVoiceMap: Record<string, string> = {
      "Kite-DJ-ZeroShot": (
        process.env.FISH_AUDIO_VOICE_ID_SPEED ||
        "bdd21bb7c33f400db5dc044398686ee4"
      ).trim(),
      "Kite-DJ-Voice2": (
        process.env.FISH_AUDIO_VOICE_ID_2 || "93eb0e27b1be4ea5b74ce7179abd3a94"
      ).trim(),
    };
    const fishVoiceId = fishVoiceMap[requestedVoice] || "";
    const fishModel = (process.env.FISH_AUDIO_MODEL || "s2.1-pro-free").trim();

    let lastStatus = 500;
    let lastErrorText = "TTS synthesis failed";

    // ─── TIER 1: Fish Audio Cloned Voices (DEVON & Voice 2) ───
    if (fishKey && fishVoiceId) {
      const fishModelsToTry =
        fishModel === "s2.1-pro-free"
          ? ["s2.1-pro-free"]
          : [fishModel, "s2.1-pro-free"];

      for (const modelHeader of fishModelsToTry) {
        try {
          const upstream = await fetch("https://api.fish.audio/v1/tts", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${fishKey}`,
              "Content-Type": "application/json",
              model: modelHeader,
            },
            body: JSON.stringify({
              text,
              reference_id: fishVoiceId,
              format: "mp3",
              mp3_bitrate: 128,
              latency: "balanced",
            }),
            signal: AbortSignal.timeout(18000),
          });

          if (upstream.ok && upstream.body) {
            const contentType =
              upstream.headers.get("content-type") || "audio/mpeg";
            return new Response(upstream.body, {
              status: 200,
              headers: {
                "Content-Type": contentType.includes("audio")
                  ? contentType
                  : "audio/mpeg",
                "Cache-Control": "no-store",
                "X-Kite-TTS-Provider": `fish-audio-${modelHeader}`,
              },
            });
          }

          lastStatus = upstream.status;
          lastErrorText = await upstream.text().catch(() => "Fish Audio error");
          console.warn(
            `[Kite TTS] Fish Audio (${modelHeader}) returned ${upstream.status}:`,
            lastErrorText.slice(0, 160)
          );
        } catch (err) {
          lastErrorText =
            err instanceof Error
              ? err.message
              : "Network error calling Fish Audio TTS";
          console.warn("[Kite TTS] Fish Audio exception:", lastErrorText);
        }
      }
    }

    const nvidiaKey =
      (customApiKey.startsWith("nvapi-") ? customApiKey : "") ||
      (process.env.NVIDIA_API_KEY || "").trim();

    if (!nvidiaKey || !nvidiaKey.startsWith("nvapi-")) {
      return NextResponse.json(
        {
          error:
            fishKey && fishVoiceId
              ? `Fish Audio TTS error (${lastStatus}): ${lastErrorText.slice(0, 180)}`
              : "Missing Fish Audio or NVIDIA NIM API key for TTS.",
        },
        { status: fishKey && fishVoiceId ? 502 : 400 }
      );
    }

    // Strip Fish Audio inline emotion tags (e.g. "(excited)", "(warm)") before NVIDIA Magpie fallback
    const magpieText = text
      .replace(
        /\((?:excited|warm|relaxed|soft|confident|chuckle|laughing|whispering|sigh|happy|sad|calm|energetic)\)\s*/gi,
        ""
      )
      .replace(/\s+/g, " ")
      .trim();

    // ─── TIER 2: NVIDIA NIM Magpie-TTS-Zeroshot (if custom NIM endpoint configured) ───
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

        for (const endpoint of zeroShotEndpoints) {
          try {
            const form = new FormData();
            form.append("text", magpieText || text);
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

    // ─── TIER 3: NVIDIA NIM Magpie-TTS-Multilingual preset (guaranteed fallback) ───
    const fallbackPresetVoice = PRESET_VOICES.has(requestedVoice)
      ? requestedVoice
      : "Magpie-Multilingual.EN-US.Leo";

    for (const endpoint of NVIDIA_MAGPIE_MULTILINGUAL_ENDPOINTS) {
      try {
        const form = new FormData();
        form.append("text", magpieText || text);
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
