import { loadFont as loadBeVietnamPro } from "@remotion/google-fonts/BeVietnamPro";
import { loadFont as loadLexend } from "@remotion/google-fonts/Lexend";
import { loadFont as loadMontserrat } from "@remotion/google-fonts/Montserrat";
import { loadFont as loadOswald } from "@remotion/google-fonts/Oswald";
import { DEFAULT_SUBTITLE_STYLE } from "../lib/subtitle-defaults";

export { DEFAULT_SUBTITLE_STYLE };

const montserrat = loadMontserrat("normal", {
  weights: ["700", "800"],
  subsets: ["vietnamese"],
});

const beVietnamPro = loadBeVietnamPro("normal", {
  weights: ["700", "800"],
  subsets: ["vietnamese"],
});

const lexend = loadLexend("normal", {
  weights: ["700", "800"],
  subsets: ["vietnamese"],
});

const oswald = loadOswald("normal", {
  weights: ["700"],
  subsets: ["vietnamese"],
});

export interface SubtitleFontOption {
  id: string;
  label: string;
  note: string;
  fontFamily: string;
}

export const SUBTITLE_FONTS: SubtitleFontOption[] = [
  {
    id: "montserrat",
    label: "Montserrat",
    note: "Hiện đại, chuẩn TikTok",
    fontFamily: montserrat.fontFamily,
  },
  {
    id: "be-vietnam-pro",
    label: "Be Vietnam Pro",
    note: "Rõ nét, chuẩn tin tức",
    fontFamily: beVietnamPro.fontFamily,
  },
  {
    id: "lexend",
    label: "Lexend",
    note: "Dễ đọc, bo tròn nhẹ",
    fontFamily: lexend.fontFamily,
  },
  {
    id: "oswald",
    label: "Oswald",
    note: "Cao, đậm, ấn tượng mạnh",
    fontFamily: oswald.fontFamily,
  },
];

export function resolveSubtitleFontFamily(fontId: string | undefined): string {
  const found = SUBTITLE_FONTS.find((font) => font.id === fontId);
  return found?.fontFamily ?? SUBTITLE_FONTS[0].fontFamily;
}
