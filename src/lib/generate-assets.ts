import { existsSync } from "node:fs";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { cleanupOldTempDirs } from "@/lib/cleanup-temp";
import {
  buildProportionalWordTimings,
  convertWavBufferToMp3File,
  isF5TtsInstalled,
  synthesizeF5SpeechWav,
} from "@/lib/f5-tts";
import { probeDuration, trimEdgeSilenceMp3 } from "@/lib/ffmpeg";
import {
  isJobId,
  jobTempDir,
  publicRoot,
  publicUrl,
  type JobManifest,
  type JobScene,
} from "@/lib/jobs";
import { PipelineError } from "@/lib/pipeline-error";
import {
  enhanceNaturalSpeechCadence,
  mapAlignmentToOriginalWords,
  normalizeTextWithSegments,
} from "@/lib/pronunciation-normalizer";
import { downloadImageToTemp } from "@/lib/search-web-images";
import { clampVoiceSpeed, DEFAULT_VOICE_IDS } from "@/lib/voice-storage";
import { generateXaiImage } from "@/lib/xai-image";
import type {
  ImageOrientation,
  ImageSource,
  SceneMotionType,
  SceneTransitionType,
  SfxType,
  TtsProvider,
  VoiceId,
  WordTiming,
} from "@/types/video";

export interface AssetRequestScene {
  id: string;
  narration: string;
  imagePrompt: string;
  imageUrl?: string;
  imageSource?: ImageSource;
  imageOrientation?: ImageOrientation;
  transitionSfx?: SfxType;
  sfxVolume?: number;
  motionType?: SceneMotionType;
  transitionType?: SceneTransitionType;
  customDurationSec?: number;
  secondaryImageUrl?: string;
  isCoverImage?: boolean;
  candidateImages?: Array<{ url: string }>;
}

export interface AssetRequest {
  voice: VoiceId;
  voiceId?: string;
  ttsProvider?: TtsProvider;
  voiceSpeed?: number;
  jobId?: string;
  targetDurationSec?: number;
  customDictionary?: Record<string, string>;
  scenes: AssetRequestScene[];
}

export interface AssetProgress {
  step: "images" | "voice";
  index: number;
  total: number;
}

export interface GeneratedAssets {
  jobId: string;
  scenes: Array<{
    imageUrl: string;
    imageSource: ImageSource;
    imageOrientation?: ImageOrientation;
    audioUrl: string;
    durationSec: number;
    audioDurationSec: number;
    tailPauseSec: number;
    secondaryImageUrl?: string;
    durationInFrames: number;
    wordTimings: WordTiming[];
  }>;
}

const IMAGE_CONCURRENCY = 2;
const SCENE_AUDIO_TAIL_PAD_SEC = 0.22;

export async function generateAssets(
  input: AssetRequest,
  onProgress: (progress: AssetProgress) => void,
): Promise<GeneratedAssets> {
  const provider: TtsProvider =
    input.ttsProvider ?? (isF5TtsInstalled() ? "f5-tts" : "elevenlabs");
  const elevenKey = process.env.ELEVENLABS_API_KEY?.trim() ?? "";
  if (provider === "elevenlabs" && !elevenKey) {
    throw new PipelineError(
      "Chưa có ELEVENLABS_API_KEY. Thêm khóa ElevenLabs vào .env.local rồi khởi động lại server.",
      500,
    );
  }

  const jobId = input.jobId && isJobId(input.jobId) ? input.jobId : crypto.randomUUID();
  const directory = jobTempDir(jobId);
  await mkdir(directory, { recursive: true });
  void cleanupOldTempDirs({ excludeJobId: jobId });

  const total = input.scenes.length;
  const files: JobManifest["scenes"] = new Array(total);
  let completedImages = 0;

  await runWithConcurrency(input.scenes, IMAGE_CONCURRENCY, async (scene, index) => {
    const reusedFile = await tryReuseSceneImage(scene.imageUrl, jobId, directory, index);
    const imageFile =
      reusedFile ??
      (
        await generateXaiImage({
          prompt: scene.imagePrompt,
          sceneId: scene.id,
          jobId,
        })
      ).fileName;

    files[index] = {
      narration: scene.narration.trim(),
      imageFile,
      imageSource: reusedFile ? (scene.imageSource ?? "article") : "ai",
      imageOrientation: reusedFile ? scene.imageOrientation : "vertical",
      audioFile: "",
      ...(scene.transitionSfx ? { transitionSfx: scene.transitionSfx } : {}),
      ...(typeof scene.sfxVolume === "number" ? { sfxVolume: scene.sfxVolume } : {}),
      ...(scene.motionType ? { motionType: scene.motionType } : {}),
      ...(scene.transitionType ? { transitionType: scene.transitionType } : {}),
      ...(scene.isCoverImage ? { isCoverImage: true } : {}),
    };

    completedImages += 1;
    onProgress({ step: "images", index: completedImages, total });
  });

  const voiceSpeed = 1.0;

  for (let index = 0; index < total; index += 1) {
    onProgress({ step: "voice", index: index + 1, total });
    const audioFile = `scene-${pad(index + 1)}.mp3`;
    const audioPath = path.join(directory, audioFile);
    const sceneInput = input.scenes[index];
    const narration = sceneInput.narration;
    const tailPauseSec = SCENE_AUDIO_TAIL_PAD_SEC;
    let audioDurationSec = 3;

    if (provider === "f5-tts") {
      const normalized = normalizeTextWithSegments(narration, input.customDictionary);
      const spokenText = enhanceNaturalSpeechCadence(
        normalized.spokenText || narration.trim(),
      );
      const wavBuffer = await synthesizeF5SpeechWav(spokenText, voiceSpeed);
      await convertWavBufferToMp3File(wavBuffer, audioPath);
      await trimEdgeSilenceMp3(audioPath);
      audioDurationSec = await probeDuration(audioPath);
      files[index].wordTimings = buildProportionalWordTimings(
        narration,
        audioDurationSec,
      );
    } else {
      const { audio, wordTimings } = await synthesizeSpeech(
        narration,
        input.voice,
        elevenKey,
        input.customDictionary,
        input.voiceId,
        voiceSpeed,
      );
      await writeFile(audioPath, audio);
      await trimEdgeSilenceMp3(audioPath);
      audioDurationSec = await probeDuration(audioPath);
      files[index].wordTimings = buildProportionalWordTimings(
        narration,
        audioDurationSec,
      );
      if (wordTimings.length > 0 && wordTimings.length === files[index].wordTimings?.length) {
        const lastRawEnd = wordTimings[wordTimings.length - 1]?.endSec ?? audioDurationSec;
        const scale = lastRawEnd > 0 ? audioDurationSec / lastRawEnd : 1;
        files[index].wordTimings = wordTimings.map((wt) => ({
          word: wt.word,
          startSec: Number(Math.max(0, wt.startSec * scale).toFixed(3)),
          endSec: Number(Math.min(audioDurationSec, wt.endSec * scale).toFixed(3)),
        }));
      }
    }

    const sceneDurationSec = Number(
      Math.max(audioDurationSec + tailPauseSec, 0.8).toFixed(3),
    );
    files[index].audioFile = audioFile;
    files[index].audioDurationSec = Number(audioDurationSec.toFixed(3));
    files[index].tailPauseSec = tailPauseSec;
    files[index].durationSec = sceneDurationSec;
    files[index].durationInFrames = Math.max(15, Math.round(sceneDurationSec * 30));

    if (sceneDurationSec > 6.0) {
      const secondaryFile = await resolveSecondaryImageFile(
        sceneInput,
        jobId,
        directory,
        index,
      );
      if (secondaryFile) {
        files[index].secondaryImageFile = secondaryFile;
      }
    }
  }

  const manifest: JobManifest = { jobId, voice: input.voice, scenes: files };
  await writeFile(path.join(directory, "manifest.json"), JSON.stringify(manifest), "utf8");

  return {
    jobId,
    scenes: files.map((scene) => ({
      imageUrl: publicUrl(path.join("temp", jobId, scene.imageFile)),
      imageSource: scene.imageSource ?? "ai",
      ...(scene.imageOrientation ? { imageOrientation: scene.imageOrientation } : {}),
      ...(scene.secondaryImageFile
        ? {
            secondaryImageUrl: publicUrl(
              path.join("temp", jobId, scene.secondaryImageFile),
            ),
          }
        : {}),
      audioUrl: publicUrl(path.join("temp", jobId, scene.audioFile)),
      durationSec: scene.durationSec ?? 3,
      audioDurationSec: scene.audioDurationSec ?? scene.durationSec ?? 3,
      tailPauseSec: scene.tailPauseSec ?? SCENE_AUDIO_TAIL_PAD_SEC,
      durationInFrames: scene.durationInFrames ?? 90,
      wordTimings: scene.wordTimings ?? [],
    })),
  };
}

async function resolveSecondaryImageFile(
  scene: AssetRequestScene,
  jobId: string,
  directory: string,
  index: number,
): Promise<string | null> {
  if (scene.secondaryImageUrl) {
    const reused = await tryReuseSceneImage(
      scene.secondaryImageUrl,
      jobId,
      directory,
      index + 1000,
    );
    if (reused) {
      return reused;
    }
    const downloaded = await downloadImageToTemp(
      scene.secondaryImageUrl,
      jobId,
      `secondary-scene-${index + 1}`,
    );
    if (downloaded) {
      return path.basename(downloaded.url);
    }
  }

  const fallbackCandidate = scene.candidateImages?.[1]?.url;
  if (fallbackCandidate) {
    const downloaded = await downloadImageToTemp(
      fallbackCandidate,
      jobId,
      `secondary-scene-${index + 1}`,
    );
    if (downloaded) {
      return path.basename(downloaded.url);
    }
  }

  return null;
}

async function tryReuseSceneImage(
  imageUrl: string | undefined,
  jobId: string,
  targetDir: string,
  index: number,
): Promise<string | null> {
  if (!imageUrl || !imageUrl.startsWith("/temp/")) {
    return null;
  }

  const relative = imageUrl.slice(1).split("/").filter(Boolean);
  if (relative.length !== 3 || relative[0] !== "temp" || relative.some((part) => part.includes(".."))) {
    return null;
  }

  const sourcePath = path.join(publicRoot(), ...relative);
  if (!existsSync(sourcePath)) {
    return null;
  }

  const sourceJobId = relative[1];
  const sourceFile = relative[2];
  if (!/^(scene|article|upload-scene|search-scene)-[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp)$/.test(sourceFile)) {
    return null;
  }

  if (sourceJobId === jobId) {
    return sourceFile;
  }

  const ext = path.extname(sourceFile) || ".jpg";
  const copiedFile = `scene-${pad(index + 1)}-reused${ext}`;
  await copyFile(sourcePath, path.join(targetDir, copiedFile));
  return copiedFile;
}

async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<void>,
): Promise<void> {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const current = cursor;
      cursor += 1;
      if (current >= items.length) {
        return;
      }
      await worker(items[current], current);
    }
  });
  await Promise.all(workers);
}

interface ElevenLabsAlignment {
  characters?: string[];
  character_start_times_seconds?: number[];
  character_end_times_seconds?: number[];
}

interface ElevenLabsTimestampResponse {
  audio_base64?: string;
  alignment?: ElevenLabsAlignment | null;
}

async function synthesizeSpeech(
  narration: string,
  voice: VoiceId,
  apiKey: string,
  customDictionary?: Record<string, string>,
  customVoiceId?: string,
  voiceSpeed = 1.0,
): Promise<{ audio: Buffer; wordTimings: WordTiming[]; alignmentEndSec: number | null }> {
  const normalized = normalizeTextWithSegments(narration, customDictionary);
  const ttsText = enhanceNaturalSpeechCadence(
    normalized.spokenText || narration.trim(),
  );
  const resolvedVoiceId =
    customVoiceId?.trim() ||
    process.env.ELEVENLABS_VOICE_ID?.trim() ||
    DEFAULT_VOICE_IDS[voice];
  const safeSpeed = clampVoiceSpeed(voiceSpeed);

  const response = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(resolvedVoiceId)}/with-timestamps`,
    {
      method: "POST",
      headers: {
        "xi-api-key": apiKey,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        text: ttsText,
        model_id: "eleven_flash_v2_5",
        language_code: "vi",
        voice_settings: {
          stability: 0.65,
          similarity_boost: 0.78,
          style: 0.22,
          use_speaker_boost: true,
          speed: safeSpeed,
        },
      }),
      signal: AbortSignal.timeout(60_000),
    },
  );

  if (response.status === 401) {
    const detail = await safeErrorText(response);
    console.warn("[elevenlabs] 401:", detail);
    throw new PipelineError(
      `ELEVENLABS_API_KEY bị từ chối (401)${detail ? `: ${detail}` : ". Dán khóa hợp lệ từ ElevenLabs vào .env.local rồi khởi động lại server."}`,
      500,
    );
  }

  if (response.status === 402 || response.status === 429) {
    const detail = await safeErrorText(response);
    throw new PipelineError(
      `Tài khoản ElevenLabs đã hết quota hoặc vượt giới hạn tốc độ (${response.status})${detail ? `: ${detail}` : "."}`,
      429,
    );
  }

  if (response.status === 400) {
    const detail = await safeErrorText(response);
    throw new PipelineError(
      `Yêu cầu ElevenLabs không hợp lệ (400, kiểm tra voice_id hoặc nội dung thoại)${detail ? `: ${detail}` : "."}`,
      400,
    );
  }

  if (!response.ok) {
    const detail = await safeErrorText(response);
    throw new PipelineError(
      `ElevenLabs không tạo được giọng đọc (${response.status})${detail ? `: ${detail}` : "."}`,
      502,
    );
  }

  const payload = (await response.json()) as ElevenLabsTimestampResponse;
  if (typeof payload.audio_base64 !== "string" || !payload.audio_base64) {
    throw new PipelineError("ElevenLabs không trả về dữ liệu âm thanh.", 502);
  }

  const audio = Buffer.from(payload.audio_base64, "base64");
  if (audio.length < 256) {
    throw new PipelineError("File giọng đọc trả về quá ngắn. Vui lòng thử lại.", 502);
  }

  const mappedTimings = mapAlignmentToOriginalWords(normalized, payload.alignment);
  const wordTimings =
    mappedTimings.length > 0 ? mappedTimings : alignmentToWordTimings(payload.alignment);
  const endTimes = payload.alignment?.character_end_times_seconds;
  const lastEnd =
    Array.isArray(endTimes) && endTimes.length > 0
      ? Number(endTimes[endTimes.length - 1])
      : NaN;
  const alignmentEndSec =
    Number.isFinite(lastEnd) && lastEnd > 0 ? lastEnd : null;
  return { audio, wordTimings, alignmentEndSec };
}

function alignmentToWordTimings(alignment: ElevenLabsAlignment | null | undefined): WordTiming[] {
  const chars = alignment?.characters;
  const starts = alignment?.character_start_times_seconds;
  const ends = alignment?.character_end_times_seconds;
  if (!Array.isArray(chars) || !Array.isArray(starts) || !Array.isArray(ends)) {
    return [];
  }

  const length = Math.min(chars.length, starts.length, ends.length);
  const words: WordTiming[] = [];
  let currentWord = "";
  let wordStart = 0;
  let wordEnd = 0;

  for (let i = 0; i < length; i += 1) {
    const ch = chars[i] ?? "";
    const start = Number(starts[i]);
    const end = Number(ends[i]);

    if (/^\s+$/.test(ch) || ch === "") {
      if (currentWord.length > 0) {
        words.push({
          word: currentWord,
          startSec: wordStart,
          endSec: Math.max(wordStart, wordEnd),
        });
        currentWord = "";
      }
      continue;
    }

    if (currentWord.length === 0) {
      wordStart = Number.isFinite(start) ? start : 0;
    }
    currentWord += ch;
    if (Number.isFinite(end)) {
      wordEnd = end;
    }
  }

  if (currentWord.length > 0) {
    words.push({
      word: currentWord,
      startSec: wordStart,
      endSec: Math.max(wordStart, wordEnd),
    });
  }

  return words;
}

async function safeErrorText(response: Response): Promise<string> {
  try {
    const payload = (await response.json()) as { detail?: { message?: string } | string; message?: string };
    if (typeof payload.detail === "string") {
      return payload.detail.slice(0, 180);
    }
    if (payload.detail && typeof payload.detail.message === "string") {
      return payload.detail.message.slice(0, 180);
    }
    if (typeof payload.message === "string") {
      return payload.message.slice(0, 180);
    }
  } catch {
    return "";
  }
  return "";
}

function pad(value: number): string {
  return value.toString().padStart(2, "0");
}
