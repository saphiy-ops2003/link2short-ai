"use client";

import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { resolveSubtitleFontFamily } from "./fonts";
import type { SubtitleStyle, WordTiming } from "../types/video";

export interface KaraokeSceneInput {
  narration: string;
  wordTimings?: WordTiming[];
}

interface TimedPhraseChunk {
  words: WordTiming[];
  startSec: number;
  endSec: number;
}

interface KaraokeSubtitleProps {
  scene: KaraokeSceneInput;
  durationInFrames: number;
  subtitleStyle: SubtitleStyle;
  showSubtitles: boolean;
}

export function KaraokeSubtitle({
  scene,
  durationInFrames,
  subtitleStyle,
  showSubtitles,
}: KaraokeSubtitleProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  if (!showSubtitles || subtitleStyle.enabled === false) {
    return null;
  }

  const wordsPerGroup = Math.max(
    3,
    Math.min(8, subtitleStyle.wordsPerGroup ?? 6),
  );
  const timings = resolveWordTimings(scene, durationInFrames, fps);
  if (timings.length === 0) {
    return null;
  }

  const chunks = groupWordsIntoPhrases(timings, wordsPerGroup);
  const currentTimeSec = frame / fps;

  const activeChunk =
    chunks.find(
      (chunk) =>
        currentTimeSec >= chunk.startSec && currentTimeSec <= chunk.endSec,
    ) ??
    chunks.find(
      (chunk) =>
        currentTimeSec >= chunk.startSec - 0.08 &&
        currentTimeSec <= chunk.endSec + 0.12,
    );

  if (!activeChunk) {
    return null;
  }

  const presetMode = subtitleStyle.presetMode ?? "hormozi-bounce";
  const fontFamily = resolveSubtitleFontFamily(subtitleStyle.fontId);
  const textColor = subtitleStyle.textColor ?? "#FFFFFF";
  const highlightColor = subtitleStyle.highlightColor || "#FFD700";
  const activeScale =
    presetMode === "clean-stroke"
      ? 1.06
      : Math.max(1.0, Math.min(1.4, subtitleStyle.activeScale ?? 1.18));
  const bottomOffset = subtitleStyle.bottomOffset ?? 380;

  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: bottomOffset,
        paddingLeft: 65,
        paddingRight: 110,
        paddingTop: 10,
        paddingBottom: 10,
        overflow: "visible",
        display: "flex",
        flexWrap: "wrap",
        justifyContent: "center",
        alignItems: "center",
        gap: "12px 16px",
        textAlign: "center",
        pointerEvents: "none",
        zIndex: 30,
      }}
    >
      {activeChunk.words.map((item, wordIdx) => {
        const isActive =
          currentTimeSec >= item.startSec && currentTimeSec <= item.endSec;
        const framesSinceWordStart = Math.max(
          0,
          frame - Math.round(item.startSec * fps),
        );

        const popSpring = isActive
          ? spring({
              frame: framesSinceWordStart,
              fps: 30,
              config: { damping: 12, stiffness: 260, mass: 0.5 },
            })
          : 0;

        const scale = isActive
          ? interpolate(popSpring, [0, 1], [1.0, activeScale])
          : 1;

        const isStatOrScore = /\d/.test(item.word);
        const activeColor =
          presetMode === "hormozi-bounce" && isStatOrScore
            ? "#22C55E"
            : highlightColor;

        const isPillActive = isActive && presetMode === "pill-box";

        return (
          <span
            key={`${activeChunk.startSec}-${wordIdx}-${item.word}`}
            style={{
              display: "inline-block",
              fontFamily,
              fontSize: subtitleStyle.fontSize,
              fontWeight: 800,
              lineHeight: 1.38,
              paddingTop: 10,
              paddingBottom: 10,
              paddingLeft: isPillActive ? 14 : 2,
              paddingRight: isPillActive ? 14 : 2,
              overflow: "visible",
              textTransform: subtitleStyle.uppercase ? "uppercase" : "none",
              color: isPillActive
                ? "#09090B"
                : isActive
                  ? activeColor
                  : textColor,
              backgroundColor: isPillActive ? highlightColor : "transparent",
              borderRadius: isPillActive ? 14 : 0,
              WebkitTextStroke: isPillActive ? "0px transparent" : "8px #000000",
              paintOrder: "stroke fill",
              textShadow: isPillActive
                ? "0 4px 12px rgba(0,0,0,0.45)"
                : "0 6px 18px rgba(0,0,0,0.9), -2px -2px 0 #000, 2px -2px 0 #000, -2px 2px 0 #000, 2px 2px 0 #000",
              transform: `scale(${scale})`,
              willChange: "transform",
            }}
          >
            {item.word}
          </span>
        );
      })}
    </div>
  );
}

function resolveWordTimings(
  scene: KaraokeSceneInput,
  durationInFrames: number,
  fps: number,
): WordTiming[] {
  if (scene.wordTimings && scene.wordTimings.length > 0) {
    return scene.wordTimings;
  }

  const words = scene.narration
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  if (words.length === 0) {
    return [];
  }

  const totalSec = Math.max(0.4, durationInFrames / Math.max(1, fps));
  const stepSec = totalSec / words.length;

  return words.map((word, idx) => ({
    word,
    startSec: idx * stepSec,
    endSec: (idx + 1) * stepSec,
  }));
}

function groupWordsIntoPhrases(
  timings: WordTiming[],
  wordsPerGroup: number,
): TimedPhraseChunk[] {
  const groups: WordTiming[][] = [];
  let current: WordTiming[] = [];
  let charCount = 0;

  for (const item of timings) {
    const nextChars = charCount + (current.length > 0 ? 1 : 0) + item.word.length;
    const prevWord = current[current.length - 1]?.word ?? "";
    const prevEndedSentence = current.length > 0 && /[.!?…]$/.test(prevWord);
    const prevEndedComma = current.length >= 4 && /[,;]$/.test(prevWord);

    if (
      current.length > 0 &&
      (prevEndedSentence ||
        prevEndedComma ||
        current.length >= wordsPerGroup ||
        nextChars > 38)
    ) {
      groups.push(current);
      current = [item];
      charCount = item.word.length;
    } else {
      current.push(item);
      charCount = nextChars;
    }
  }

  if (current.length > 0) {
    groups.push(current);
  }

  if (groups.length >= 2 && groups[groups.length - 1].length === 1) {
    const prev = groups[groups.length - 2];
    const lastPrevWord = prev[prev.length - 1]?.word ?? "";
    if (prev.length >= 3 && !/[.!?…]$/.test(lastPrevWord)) {
      const moved = prev.pop();
      if (moved) {
        groups[groups.length - 1].unshift(moved);
      }
    }
  }

  return groups.map((words) => ({
    words,
    startSec: words[0]?.startSec ?? 0,
    endSec: words[words.length - 1]?.endSec ?? 0,
  }));
}
