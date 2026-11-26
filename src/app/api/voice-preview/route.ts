import { synthesizeF5SpeechWav } from "@/lib/f5-tts";
import { VOICE_OPTIONS } from "@/lib/options";
import { PipelineError } from "@/lib/pipeline-error";
import { normalizeTextForTts } from "@/lib/pronunciation-normalizer";
import { DEFAULT_VOICE_IDS } from "@/lib/voice-storage";
import type { TtsProvider, VoiceId } from "@/types/video";

export const maxDuration = 60;

const DEFAULT_SAMPLE_TEXT =
  "Chào mừng anh em đến với Hóng Biến Sân Cỏ, tin nóng bóng đá Việt Nam hôm nay có biến cực căng!";

export async function POST(request: Request) {
  let body: Record<string, unknown> = {};
  try {
    const raw: unknown = await request.json();
    if (raw && typeof raw === "object") {
      body = raw as Record<string, unknown>;
    }
  } catch {
    // allow empty body with defaults
  }

  const ttsProvider: TtsProvider =
    body.ttsProvider === "elevenlabs" ? "elevenlabs" : "f5-tts";
  const sampleText =
    typeof body.text === "string" && body.text.trim()
      ? body.text.trim().slice(0, 300)
      : DEFAULT_SAMPLE_TEXT;
  const ttsText = normalizeTextForTts(sampleText);

  if (ttsProvider === "f5-tts") {
    try {
      const wavBuffer = await synthesizeF5SpeechWav(ttsText);
      return new Response(new Uint8Array(wavBuffer), {
        status: 200,
        headers: {
          "Content-Type": "audio/wav",
          "Cache-Control": "no-store",
        },
      });
    } catch (error) {
      const message =
        error instanceof PipelineError
          ? error.message
          : "Không thể nghe thử giọng F5-TTS-Vietnamese.";
      return Response.json({ error: message }, { status: 500 });
    }
  }

  const elevenKey = process.env.ELEVENLABS_API_KEY?.trim();
  if (!elevenKey) {
    return Response.json(
      { error: "Chưa có ELEVENLABS_API_KEY trong .env.local." },
      { status: 500 },
    );
  }

  const rawVoiceId = typeof body.voiceId === "string" ? body.voiceId.trim() : "";
  const customVoiceId = /^[a-zA-Z0-9_-]{8,64}$/.test(rawVoiceId)
    ? rawVoiceId
    : undefined;
  const voice: VoiceId = VOICE_OPTIONS.some((v) => v.id === body.voice)
    ? (body.voice as VoiceId)
    : "ngoc-anh";
  const resolvedVoiceId =
    customVoiceId ||
    process.env.ELEVENLABS_VOICE_ID?.trim() ||
    DEFAULT_VOICE_IDS[voice];

  try {
    const response = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(resolvedVoiceId)}`,
      {
        method: "POST",
        headers: {
          "xi-api-key": elevenKey,
          "Content-Type": "application/json",
          Accept: "audio/mpeg",
        },
        body: JSON.stringify({
          text: ttsText,
          model_id: "eleven_flash_v2_5",
          language_code: "vi",
          voice_settings: {
            stability: 0.65,
            similarity_boost: 0.78,
            style: 0.25,
            use_speaker_boost: true,
          },
        }),
        signal: AbortSignal.timeout(25_000),
      },
    );

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      return Response.json(
        {
          error: `ElevenLabs trả về lỗi (${response.status})${detail ? `: ${detail.slice(0, 180)}` : "."}`,
        },
        { status: response.status === 401 ? 401 : 502 },
      );
    }

    const audioBuffer = await response.arrayBuffer();
    return new Response(audioBuffer, {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("[voice-preview] Error:", error);
    return Response.json(
      { error: "Không thể nghe thử giọng đọc. Vui lòng thử lại." },
      { status: 500 },
    );
  }
}
