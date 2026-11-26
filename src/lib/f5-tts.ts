import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { PipelineError } from "@/lib/pipeline-error";
import type { WordTiming } from "@/types/video";

const execFileAsync = promisify(execFile);

const DEFAULT_F5_SERVER_URL = "http://127.0.0.1:8765";

function resolveF5Dir(): string {
  const configured = process.env.F5_TTS_DIR?.trim();
  if (configured) {
    return configured;
  }
  return path.resolve(process.cwd(), "..", "f5-tts-vietnamese");
}

function resolveF5ServerUrl(): string {
  return (process.env.F5_TTS_SERVER_URL?.trim() || DEFAULT_F5_SERVER_URL).replace(
    /\/+$/,
    "",
  );
}

export function isF5TtsInstalled(): boolean {
  const dir = resolveF5Dir();
  const pythonExe = path.join(dir, ".venv", "Scripts", "python.exe");
  const serverScript = path.join(dir, "tts_server.py");
  return existsSync(pythonExe) && existsSync(serverScript);
}

let startingPromise: Promise<string> | null = null;

async function ensureF5ServerRunning(): Promise<string> {
  const serverUrl = resolveF5ServerUrl();
  try {
    const ping = await fetch(`${serverUrl}/health`, {
      signal: AbortSignal.timeout(1200),
    });
    if (ping.ok) {
      return serverUrl;
    }
  } catch {
    // server not running yet, try auto-starting it
  }

  if (startingPromise) {
    return startingPromise;
  }

  startingPromise = (async () => {
    const dir = resolveF5Dir();
    const pythonwExe = path.join(dir, ".venv", "Scripts", "pythonw.exe");
    const pythonExe = existsSync(pythonwExe)
      ? pythonwExe
      : path.join(dir, ".venv", "Scripts", "python.exe");
    const serverScript = path.join(dir, "tts_server.py");
    if (!existsSync(pythonExe) || !existsSync(serverScript)) {
      throw new PipelineError(
        `Chưa tìm thấy F5-TTS-Vietnamese tại ${dir}. Hãy kiểm tra lại cài đặt.`,
        500,
      );
    }

    const child = spawn(pythonExe, [serverScript, "--serve"], {
      cwd: dir,
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      env: {
        ...process.env,
        PYTHONUTF8: "1",
        PYTHONIOENCODING: "utf-8",
      },
    });
    child.unref();

    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 400));
      try {
        const check = await fetch(`${serverUrl}/health`, {
          signal: AbortSignal.timeout(1500),
        });
        if (check.ok) {
          return serverUrl;
        }
      } catch {
        // keep waiting for port bind
      }
    }

    throw new PipelineError(
      "Không thể mở cổng server F5-TTS-Vietnamese (127.0.0.1:8765). Kiểm tra lại Python .venv.",
      504,
    );
  })().finally(() => {
    startingPromise = null;
  });

  return startingPromise;
}

export async function synthesizeF5SpeechWav(
  spokenText: string,
  speed = 1.0,
): Promise<Buffer> {
  const serverUrl = await ensureF5ServerRunning();
  const response = await fetch(`${serverUrl}/tts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: spokenText, speed }),
    signal: AbortSignal.timeout(180_000),
  });

  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    throw new PipelineError(
      payload.error || `F5-TTS-Vietnamese trả về lỗi (${response.status}).`,
      502,
    );
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length < 256) {
    throw new PipelineError("File giọng đọc F5-TTS trả về quá ngắn.", 502);
  }
  return buffer;
}

export async function convertWavBufferToMp3File(
  wavBuffer: Buffer,
  mp3OutputPath: string,
): Promise<void> {
  const wavPath = `${mp3OutputPath}.tmp.wav`;
  await writeFile(wavPath, wavBuffer);
  try {
    await execFileAsync(
      "ffmpeg",
      [
        "-y",
        "-i",
        wavPath,
        "-codec:a",
        "libmp3lame",
        "-b:a",
        "192k",
        mp3OutputPath,
      ],
      { windowsHide: true },
    );
  } finally {
    await rm(wavPath, { force: true }).catch(() => {});
  }
}

export function buildProportionalWordTimings(
  originalNarration: string,
  durationSec: number,
): WordTiming[] {
  const words = originalNarration.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0 || durationSec <= 0) {
    return [];
  }

  const totalChars = words.reduce((sum, w) => sum + Math.max(1, w.length), 0);
  let cursor = 0;

  return words.map((word, index) => {
    const weight = Math.max(1, word.length) / totalChars;
    const endSec =
      index === words.length - 1 ? durationSec : cursor + durationSec * weight;
    const timing: WordTiming = {
      word,
      startSec: Number(cursor.toFixed(3)),
      endSec: Number(Math.max(cursor, endSec).toFixed(3)),
    };
    cursor = endSec;
    return timing;
  });
}
