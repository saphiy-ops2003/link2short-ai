import path from "node:path";
import type {
  ImageOrientation,
  ImageSource,
  SceneMotionType,
  SceneTransitionType,
  SfxType,
  VoiceId,
  WordTiming,
} from "@/types/video";

export interface JobScene {
  narration: string;
  imageFile: string;
  imageSource?: ImageSource;
  imageOrientation?: ImageOrientation;
  audioFile: string;
  durationSec?: number;
  audioDurationSec?: number;
  tailPauseSec?: number;
  secondaryImageFile?: string;
  isCoverImage?: boolean;
  durationInFrames?: number;
  wordTimings?: WordTiming[];
  transitionSfx?: SfxType;
  sfxVolume?: number;
  motionType?: SceneMotionType;
  transitionType?: SceneTransitionType;
}

export interface JobManifest {
  jobId: string;
  voice: VoiceId;
  scenes: JobScene[];
}

const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function publicRoot(): string {
  return path.join(process.cwd(), "public");
}

export function isJobId(value: string): boolean {
  return JOB_ID.test(value);
}

export function jobTempDir(jobId: string): string {
  return path.join(publicRoot(), "temp", jobId);
}

export function jobOutputPath(jobId: string, extension: "mp4" | "srt" | "json"): string {
  return path.join(publicRoot(), "output", `${jobId}.${extension}`);
}

export function publicUrl(relativePath: string): string {
  return `/${relativePath.split(path.sep).join("/")}`;
}
