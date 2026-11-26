import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { BGM_CATALOG, type BgmTrackId } from "@/lib/bgm-catalog";
import { publicRoot } from "@/lib/jobs";

const SAMPLE_RATE = 44100;
const LOOP_DURATION_SEC = 15;

export async function ensureBgmFilesReady(): Promise<Record<BgmTrackId, string>> {
  const bgmDir = path.join(publicRoot(), "audio", "bgm");
  await mkdir(bgmDir, { recursive: true });

  const urls = {} as Record<BgmTrackId, string>;

  for (const entry of BGM_CATALOG) {
    const mp3Path = path.join(bgmDir, entry.fileName);
    if (existsSync(mp3Path)) {
      urls[entry.id] = `/audio/bgm/${entry.fileName}`;
      continue;
    }

    const wavName = `${entry.id}.wav`;
    const wavPath = path.join(bgmDir, wavName);
    if (!existsSync(wavPath)) {
      const pcm = synthesizeBgmLoopPcm(entry.id);
      const wavBuffer = encodePcm16MonoWav(pcm, SAMPLE_RATE);
      await writeFile(wavPath, wavBuffer);
    }
    urls[entry.id] = `/audio/bgm/${wavName}`;
  }

  return urls;
}

interface TrackProfile {
  bpm: number;
  rootHz: number;
  fifthHz: number;
  octaveHz: number;
  pulseDepth: number;
}

const TRACK_PROFILES: Record<BgmTrackId, TrackProfile> = {
  "epic-news": {
    bpm: 120,
    rootHz: 110,
    fifthHz: 164.81,
    octaveHz: 220,
    pulseDepth: 0.72,
  },
  "dramatic-beat": {
    bpm: 128,
    rootHz: 98,
    fifthHz: 146.83,
    octaveHz: 196,
    pulseDepth: 0.8,
  },
  "intense-match": {
    bpm: 136,
    rootHz: 82.41,
    fifthHz: 123.47,
    octaveHz: 164.81,
    pulseDepth: 0.85,
  },
  "emotional-story": {
    bpm: 92,
    rootHz: 130.81,
    fifthHz: 196,
    octaveHz: 261.63,
    pulseDepth: 0.45,
  },
};

function synthesizeBgmLoopPcm(trackId: BgmTrackId): Int16Array {
  const profile = TRACK_PROFILES[trackId];
  const totalSamples = SAMPLE_RATE * LOOP_DURATION_SEC;
  const out = new Int16Array(totalSamples);
  const beatSec = 60 / profile.bpm;

  for (let i = 0; i < totalSamples; i += 1) {
    const t = i / SAMPLE_RATE;
    const beatPos = (t % beatSec) / beatSec;

    // Seamless loop envelope at edges (30ms crossfade-ready taper)
    const edgeFade = Math.min(1, t / 0.03, (LOOP_DURATION_SEC - t) / 0.03);

    // Warm sub-bass + fifth synth pad with rhythmic pulse
    const pulse = (1 - profile.pulseDepth) + profile.pulseDepth * Math.exp(-beatPos * 4.5);
    const pad =
      Math.sin(2 * Math.PI * profile.rootHz * t) * 0.45 +
      Math.sin(2 * Math.PI * profile.fifthHz * t) * 0.28 +
      Math.sin(2 * Math.PI * profile.octaveHz * t) * 0.16;

    // Soft percussive kick pulse on each beat
    const kickEnv = Math.exp(-beatPos * 18);
    const kickFreq = 52 + 75 * Math.exp(-beatPos * 26);
    const kick = Math.sin(2 * Math.PI * kickFreq * (t % beatSec)) * kickEnv * 0.35;

    const sample = Math.tanh((pad * pulse + kick) * 0.85) * edgeFade;
    out[i] = Math.round(sample * 21000);
  }

  return out;
}

function encodePcm16MonoWav(samples: Int16Array, sampleRate: number): Buffer {
  const dataBytes = samples.length * 2;
  const buffer = Buffer.alloc(44 + dataBytes);

  buffer.write("RIFF", 0, 4, "ascii");
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write("WAVE", 8, 4, "ascii");
  buffer.write("fmt ", 12, 4, "ascii");
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36, 4, "ascii");
  buffer.writeUInt32LE(dataBytes, 40);

  for (let i = 0; i < samples.length; i += 1) {
    buffer.writeInt16LE(samples[i], 44 + i * 2);
  }

  return buffer;
}
