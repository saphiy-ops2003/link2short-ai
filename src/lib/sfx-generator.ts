import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { publicRoot } from "@/lib/jobs";
import { SFX_CATALOG, type ActiveSfxType } from "@/lib/sfx-catalog";

const SAMPLE_RATE = 44100;

export async function ensureSfxFilesReady(): Promise<Record<ActiveSfxType, string>> {
  const sfxDir = path.join(publicRoot(), "audio", "sfx");
  await mkdir(sfxDir, { recursive: true });

  const urls = {} as Record<ActiveSfxType, string>;

  for (const entry of SFX_CATALOG) {
    const mp3Path = path.join(sfxDir, `${entry.id}.mp3`);
    if (existsSync(mp3Path)) {
      urls[entry.id] = `/audio/sfx/${entry.id}.mp3`;
      continue;
    }

    const wavPath = path.join(sfxDir, `${entry.id}.wav`);
    if (!existsSync(wavPath)) {
      const pcm = synthesizeSfxPcm(entry.id);
      const wavBuffer = encodePcm16MonoWav(pcm, SAMPLE_RATE);
      await writeFile(wavPath, wavBuffer);
    }
    urls[entry.id] = `/audio/sfx/${entry.id}.wav`;
  }

  return urls;
}

function synthesizeSfxPcm(type: ActiveSfxType): Int16Array {
  switch (type) {
    case "impact":
      return generateImpact(0.65);
    case "whoosh":
      return generateWhoosh(0.45);
    case "riser":
      return generateRiser(0.75);
    case "whistle":
      return generateWhistle(0.5);
  }
}

function generateImpact(durationSec: number): Int16Array {
  const count = Math.floor(SAMPLE_RATE * durationSec);
  const out = new Int16Array(count);
  let phase = 0;

  for (let i = 0; i < count; i += 1) {
    const t = i / SAMPLE_RATE;
    const freq = 40 + 140 * Math.exp(-t * 16);
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    const sub = Math.sin(phase) * Math.exp(-t * 5.2);
    const click = (Math.random() * 2 - 1) * Math.exp(-t * 45) * 0.4;
    const sample = Math.tanh((sub * 0.9 + click) * 1.4);
    out[i] = Math.round(sample * 29000);
  }
  return out;
}

function generateWhoosh(durationSec: number): Int16Array {
  const count = Math.floor(SAMPLE_RATE * durationSec);
  const out = new Int16Array(count);
  let low = 0;
  let prev = 0;

  for (let i = 0; i < count; i += 1) {
    const t = i / SAMPLE_RATE;
    const norm = t / durationSec;
    const env = Math.sin(Math.PI * norm) ** 1.6;
    const cutoff = 0.08 + 0.35 * Math.sin(Math.PI * norm);
    const white = Math.random() * 2 - 1;
    low += cutoff * (white - low);
    const band = low - prev * 0.55;
    prev = low;
    const sample = Math.tanh(band * env * 2.4);
    out[i] = Math.round(sample * 24000);
  }
  return out;
}

function generateRiser(durationSec: number): Int16Array {
  const count = Math.floor(SAMPLE_RATE * durationSec);
  const out = new Int16Array(count);
  let phase = 0;

  for (let i = 0; i < count; i += 1) {
    const t = i / SAMPLE_RATE;
    const norm = t / durationSec;
    const freq = 180 + 760 * norm * norm;
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    const swell = Math.pow(norm, 1.5) * (norm > 0.88 ? (1 - norm) / 0.12 : 1);
    const tone = Math.sin(phase) * 0.7 + Math.sin(phase * 1.5) * 0.25;
    const air = (Math.random() * 2 - 1) * 0.15;
    const sample = Math.tanh((tone + air) * swell * 1.3);
    out[i] = Math.round(sample * 24000);
  }
  return out;
}

function generateWhistle(durationSec: number): Int16Array {
  const count = Math.floor(SAMPLE_RATE * durationSec);
  const out = new Int16Array(count);

  for (let i = 0; i < count; i += 1) {
    const t = i / SAMPLE_RATE;
    const inFirst = t >= 0.02 && t <= 0.17;
    const inSecond = t >= 0.22 && t <= 0.47;
    if (!inFirst && !inSecond) {
      out[i] = 0;
      continue;
    }
    const localEnv = inFirst
      ? Math.sin(Math.PI * ((t - 0.02) / 0.15))
      : Math.sin(Math.PI * ((t - 0.22) / 0.25));
    const trill = 0.8 + 0.2 * Math.sin(2 * Math.PI * 38 * t);
    const s =
      (Math.sin(2 * Math.PI * 2820 * t) * 0.65 +
        Math.sin(2 * Math.PI * 3040 * t) * 0.35) *
      localEnv *
      trill;
    out[i] = Math.round(Math.tanh(s * 1.2) * 22000);
  }
  return out;
}

function encodePcm16MonoWav(samples: Int16Array, sampleRate: number): Buffer {
  const dataBytes = samples.length * 2;
  const buffer = Buffer.alloc(44 + dataBytes);

  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20); // PCM format
  buffer.writeUInt16LE(1, 22); // Mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28); // Byte rate
  buffer.writeUInt16LE(2, 32); // Block align
  buffer.writeUInt16LE(16, 34); // Bits per sample
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataBytes, 40);

  for (let i = 0; i < samples.length; i += 1) {
    buffer.writeInt16LE(samples[i], 44 + i * 2);
  }

  return buffer;
}
