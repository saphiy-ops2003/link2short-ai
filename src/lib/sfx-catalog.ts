import type { SfxType } from "@/types/video";

export type ActiveSfxType = Exclude<SfxType, "none">;

export interface SfxCatalogEntry {
  id: ActiveSfxType;
  label: string;
  shortLabel: string;
}

export const SFX_CATALOG: readonly SfxCatalogEntry[] = [
  { id: "impact", label: "💥 Impact (Trầm nhấn)", shortLabel: "💥 Impact" },
  { id: "whoosh", label: "💨 Whoosh (Lướt chuyển cảnh)", shortLabel: "💨 Whoosh" },
  { id: "riser", label: "📈 Riser (Đẩy cao trào)", shortLabel: "📈 Riser" },
  { id: "whistle", label: "📣 Whistle (Còi trọng tài)", shortLabel: "📣 Còi" },
];
