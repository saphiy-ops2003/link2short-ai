export interface SrtCue {
  narration: string;
  durationSec: number;
}

export function scenesToSrt(cues: SrtCue[]): string {
  let cursorMs = 0;

  return cues
    .map((cue, index) => {
      const start = cursorMs;
      const durationMs = Math.max(1, Math.round(cue.durationSec * 1000));
      cursorMs += durationMs;
      const narration = wrapCaption(cue.narration.trim() || "...", "\n");
      return `${index + 1}\n${formatTimestamp(start)} --> ${formatTimestamp(cursorMs)}\n${narration}\n`;
    })
    .join("\n");
}

export function sceneAss(narration: string, durationSec: number): string {
  const text = wrapCaption(narration.trim() || "...", "\\N");
  const end = assTime(Math.max(0.2, durationSec));
  return [
    "[Script Info]",
    "ScriptType: v4.00+",
    "PlayResX: 1080",
    "PlayResY: 1920",
    "WrapStyle: 0",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    "Style: Caption,Arial,64,&H00FFFFFF,&H000000FF,&H00000000,&H64000000,1,0,0,0,100,100,0,0,1,4,0,2,72,72,672,1",
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    `Dialogue: 0,0:00:00.00,${end},Caption,,0,0,0,,${text}`,
    "",
  ].join("\n");
}

function wrapCaption(value: string, separator: string): string {
  const words = value.replace(/\s+/g, " ").split(" ").filter(Boolean);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length > 22 && current) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }

  if (current) {
    lines.push(current);
  }

  return lines.join(separator);
}

function formatTimestamp(totalMs: number): string {
  const milliseconds = totalMs % 1000;
  const totalSeconds = Math.floor(totalMs / 1000);
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const hours = Math.floor(totalSeconds / 3600);
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)},${pad(milliseconds, 3)}`;
}

function assTime(totalSeconds: number): string {
  const centiseconds = Math.max(0, Math.round(totalSeconds * 100));
  const hours = Math.floor(centiseconds / 360000);
  const minutes = Math.floor((centiseconds % 360000) / 6000);
  const seconds = Math.floor((centiseconds % 6000) / 100);
  const fraction = centiseconds % 100;
  return `${hours}:${pad(minutes)}:${pad(seconds)}.${pad(fraction)}`;
}

function pad(value: number, width = 2): string {
  return value.toString().padStart(width, "0");
}
