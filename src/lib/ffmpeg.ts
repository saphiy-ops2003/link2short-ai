import { existsSync } from "node:fs";
import { rename, rm } from "node:fs/promises";
import ffmpeg from "fluent-ffmpeg";
import ffmpegStatic from "ffmpeg-static";
import ffprobeStatic from "ffprobe-static";
import { PipelineError } from "@/lib/pipeline-error";

const ffmpegPath = ffmpegStatic;
const ffprobePath = ffprobeStatic.path;

if (!ffmpegPath || !ffprobePath || !existsSync(ffmpegPath) || !existsSync(ffprobePath)) {
  throw new PipelineError(
    "Không tìm thấy file thực thi ffmpeg hoặc ffprobe trên máy. Hãy kiểm tra lại ffmpeg-static và ffprobe-static.",
    500,
  );
}

ffmpeg.setFfmpegPath(ffmpegPath);
ffmpeg.setFfprobePath(ffprobePath);

export { ffmpeg };

export function probeDuration(filePath: string): Promise<number> {
  return new Promise((resolve, reject) => {
    ffmpeg.ffprobe(filePath, (error, data) => {
      if (error) {
        reject(error);
        return;
      }
      const duration = data.format.duration;
      if (!duration || !Number.isFinite(duration) || duration <= 0) {
        reject(new PipelineError("Không đọc được độ dài file giọng đọc.", 500));
        return;
      }
      resolve(duration);
    });
  });
}

export function runFfmpeg(command: ffmpeg.FfmpegCommand, outputPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    command.on("end", () => resolve()).on("error", (error: Error) => reject(error)).save(outputPath);
  });
}

export async function adjustAudioTempoMp3(
  filePath: string,
  tempo: number,
): Promise<void> {
  const safeTempo = Math.max(0.5, Math.min(2.0, tempo));
  if (Math.abs(safeTempo - 1) < 0.015) {
    return;
  }

  const tempOut = `${filePath}.tempo.mp3`;
  const cmd = ffmpeg(filePath)
    .audioFilters(`atempo=${safeTempo.toFixed(4)}`)
    .audioCodec("libmp3lame")
    .audioBitrate("192k");

  await runFfmpeg(cmd, tempOut);
  try {
    await rename(tempOut, filePath);
  } catch (err) {
    await rm(tempOut, { force: true }).catch(() => {});
    throw err;
  }
}

/**
 * Cắt bỏ khoảng lặng thừa ở đầu và cuối file MP3 để giọng đọc nối liền mạch giữa các cảnh.
 */
export async function trimEdgeSilenceMp3(filePath: string): Promise<void> {
  const tempOut = `${filePath}.trimmed.mp3`;
  try {
    const originalDur = await probeDuration(filePath);
    const cmd = ffmpeg(filePath)
      .audioFilters(
        "silenceremove=start_periods=1:start_duration=0:start_threshold=-42dB,areverse,silenceremove=start_periods=1:start_duration=0:start_threshold=-42dB,areverse",
      )
      .audioCodec("libmp3lame")
      .audioBitrate("192k");

    await runFfmpeg(cmd, tempOut);
    const trimmedDur = await probeDuration(tempOut);
    if (trimmedDur >= 0.35 && trimmedDur <= originalDur + 0.05) {
      await rename(tempOut, filePath);
    } else {
      await rm(tempOut, { force: true }).catch(() => {});
    }
  } catch {
    await rm(tempOut, { force: true }).catch(() => {});
  }
}
