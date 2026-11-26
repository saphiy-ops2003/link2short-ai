"use client";

import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Download,
  Palette,
  Save,
  Settings2,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  BUILT_IN_PRESETS,
  PRESET_CHANGED_EVENT,
  applyBrandPreset,
  deleteCustomBrandPreset,
  exportBrandPresetsJson,
  getActiveBrandPreset,
  getAllBrandPresets,
  importBrandPresetsJson,
  saveNewBrandPreset,
  updateCustomBrandPreset,
} from "@/lib/brand-presets";
import { readStoredCustomVoiceId } from "@/lib/voice-storage";
import type {
  AudioEffectConfig,
  BrandPreset,
  SubtitleStyle,
  VideoEffectsConfig,
  WatermarkConfig,
} from "@/types/video";

interface BrandPresetSelectorProps {
  compact?: boolean;
  showSaveControls?: boolean;
  currentVoiceId?: string;
  currentSubtitleStyle?: SubtitleStyle;
  currentWatermark?: WatermarkConfig;
  currentAudioEffects?: AudioEffectConfig;
  currentVideoEffects?: VideoEffectsConfig;
}

export function BrandPresetSelector({
  compact = false,
  showSaveControls = false,
  currentVoiceId,
  currentSubtitleStyle,
  currentWatermark,
  currentAudioEffects,
  currentVideoEffects,
}: BrandPresetSelectorProps) {
  const [presets, setPresets] = useState<BrandPreset[]>(BUILT_IN_PRESETS);
  const [activePreset, setActivePreset] = useState<BrandPreset>(BUILT_IN_PRESETS[0]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [managerOpen, setManagerOpen] = useState(false);

  const [newName, setNewName] = useState("");
  const [newHandle, setNewHandle] = useState("@hongbiensanco");
  const [newHashtags, setNewHashtags] = useState("#hongbiensanco #bongdavietnam");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const syncFromStorage = () => {
    setPresets(getAllBrandPresets());
    setActivePreset(getActiveBrandPreset());
  };

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) {
        syncFromStorage();
      }
    });

    const handlePresetChanged = () => {
      syncFromStorage();
    };
    window.addEventListener(PRESET_CHANGED_EVENT, handlePresetChanged);
    return () => {
      active = false;
      window.removeEventListener(PRESET_CHANGED_EVENT, handlePresetChanged);
    };
  }, []);

  useEffect(() => {
    if (!dropdownOpen) {
      return;
    }
    const handleOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [dropdownOpen]);

  function showToast(msg: string) {
    setFeedback(msg);
    window.setTimeout(() => {
      setFeedback((curr) => (curr === msg ? null : curr));
    }, 3000);
  }

  function handleSelectPreset(preset: BrandPreset) {
    applyBrandPreset(preset);
    setDropdownOpen(false);
  }

  function handleSaveNew(event: React.FormEvent) {
    event.preventDefault();
    const cleanName = newName.trim();
    if (!cleanName) {
      return;
    }
    const cleanHandle = newHandle.trim() || activePreset.channelHandle;
    const tags = newHashtags
      .split(/[\s,]+/)
      .map((t) => t.trim())
      .filter(Boolean)
      .map((t) => (t.startsWith("#") ? t : `#${t}`));

    const customVoice = readStoredCustomVoiceId();
    saveNewBrandPreset({
      name: cleanName,
      channelHandle: cleanHandle,
      defaultHashtags: tags.length > 0 ? tags : activePreset.defaultHashtags,
      voiceId: customVoice || currentVoiceId || activePreset.voiceId,
      subtitleStyle: currentSubtitleStyle ?? activePreset.subtitleStyle,
      watermark: currentWatermark ?? activePreset.watermark,
      audioEffects: currentAudioEffects ?? activePreset.audioEffects,
      videoEffects: currentVideoEffects ?? activePreset.videoEffects,
    });

    setNewName("");
    showToast(`Đã lưu Preset "${cleanName}"!`);
  }

  function handleUpdateCurrent() {
    if (activePreset.isBuiltIn) {
      return;
    }
    const customVoice = readStoredCustomVoiceId();
    updateCustomBrandPreset({
      ...activePreset,
      voiceId: customVoice || currentVoiceId || activePreset.voiceId,
      subtitleStyle: currentSubtitleStyle ?? activePreset.subtitleStyle,
      watermark: currentWatermark ?? activePreset.watermark,
      audioEffects: currentAudioEffects ?? activePreset.audioEffects,
      videoEffects: currentVideoEffects ?? activePreset.videoEffects,
    });
    showToast(`Đã cập nhật Preset "${activePreset.name}"!`);
  }

  function handleExportJson() {
    const json = exportBrandPresetsJson();
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "link2short-brand-presets.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function handleImportJson(file: File) {
    setImportError(null);
    try {
      const text = await file.text();
      const imported = importBrandPresetsJson(text);
      showToast(`Đã nhập ${imported.length} Preset!`);
    } catch (caught) {
      setImportError(
        caught instanceof Error ? caught.message : "Không đọc được file JSON.",
      );
    }
  }

  const dotColor = activePreset.subtitleStyle.highlightColor || "#FFD700";

  return (
    <>
      <div ref={containerRef} className="relative inline-flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setDropdownOpen((prev) => !prev)}
          className={`inline-flex items-center gap-2 rounded-full border border-zinc-700 bg-slate-900/80 text-xs font-medium text-zinc-100 transition hover:border-[#FFD700]/60 ${
            compact ? "px-3 py-1.5" : "px-3.5 py-2"
          }`}
          title="Chuyển nhanh Bộ cấu hình thương hiệu"
        >
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: dotColor }}
          />
          <span className={compact ? "max-w-[160px] truncate" : "max-w-[240px] truncate"}>
            {activePreset.name}
          </span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
        </button>

        {showSaveControls ? (
          <>
            <button
              type="button"
              onClick={() => {
                setNewHandle(
                  currentWatermark?.type === "text" && currentWatermark.text.trim()
                    ? currentWatermark.text.trim()
                    : activePreset.channelHandle,
                );
                setManagerOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-200 transition hover:bg-emerald-500/20"
            >
              <Save className="h-3.5 w-3.5" />
              Lưu thành Preset mới
            </button>
            {!activePreset.isBuiltIn ? (
              <button
                type="button"
                onClick={handleUpdateCurrent}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#FFD700]/40 bg-[#FFD700]/10 px-3 py-1.5 text-xs font-medium text-[#FFD700] transition hover:bg-[#FFD700]/20"
              >
                Cập nhật Preset
              </button>
            ) : null}
          </>
        ) : null}

        {feedback ? (
          <span className="rounded-full bg-emerald-500/20 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
            {feedback}
          </span>
        ) : null}

        {dropdownOpen ? (
          <div className="absolute top-full left-0 z-50 mt-2 w-80 rounded-2xl border border-zinc-800 bg-slate-950 p-2 shadow-2xl shadow-black/80">
            <div className="px-2.5 py-1.5 text-[11px] font-semibold tracking-wide text-zinc-400 uppercase">
              Bộ cấu hình thương hiệu
            </div>
            <div className="flex flex-col gap-1">
              {presets.map((preset) => {
                const isActive = preset.id === activePreset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset)}
                    className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition ${
                      isActive
                        ? "bg-violet-500/15 text-zinc-50"
                        : "text-zinc-300 hover:bg-slate-900"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{
                          backgroundColor: preset.subtitleStyle.highlightColor || "#FFD700",
                        }}
                      />
                      <span className="truncate font-medium">{preset.name}</span>
                    </span>
                    {isActive ? (
                      <Check className="h-3.5 w-3.5 shrink-0 text-[#22C55E]" />
                    ) : null}
                  </button>
                );
              })}
            </div>

            <div className="mt-2 border-t border-zinc-800 pt-2">
              <button
                type="button"
                onClick={() => {
                  setDropdownOpen(false);
                  setManagerOpen(true);
                }}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-slate-900/70 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:border-violet-500/50"
              >
                <Settings2 className="h-3.5 w-3.5 text-violet-300" />
                Quản lý bộ cấu hình
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {managerOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Quản lý bộ cấu hình thương hiệu"
        >
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-zinc-800 bg-slate-950 shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <Palette className="h-5 w-5 text-[#FFD700]" />
                <div>
                  <h3 className="text-base font-semibold text-zinc-50">
                    Quản lý bộ cấu hình thương hiệu (Brand Presets)
                  </h3>
                  <p className="text-xs text-zinc-400">
                    Lưu, chuyển đổi và sao lưu thiết lập kênh (Watermark, Phụ đề, Nhạc nền, Hashtag).
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setManagerOpen(false)}
                aria-label="Đóng quản lý preset"
                className="rounded-xl p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-5">
              <form
                onSubmit={handleSaveNew}
                className="flex flex-col gap-3 rounded-2xl border border-zinc-800 bg-slate-900/60 p-4"
              >
                <p className="text-xs font-semibold tracking-wide text-emerald-300 uppercase">
                  💾 Lưu cấu hình hiện tại thành Preset mới
                </p>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <input
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Tên Preset (vd: Tin Chuyển Nhượng Đêm)"
                    maxLength={80}
                    className="rounded-xl border border-zinc-800 bg-slate-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-emerald-500"
                  />
                  <input
                    type="text"
                    value={newHandle}
                    onChange={(e) => setNewHandle(e.target.value)}
                    placeholder="Handle kênh (vd: @hongbiensanco)"
                    maxLength={60}
                    className="rounded-xl border border-zinc-800 bg-slate-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-emerald-500"
                  />
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    value={newHashtags}
                    onChange={(e) => setNewHashtags(e.target.value)}
                    placeholder="Hashtags mặc định (vd: #hongbiensanco #ngoaihanganh)"
                    maxLength={160}
                    className="flex-1 rounded-xl border border-zinc-800 bg-slate-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-emerald-500"
                  />
                  <button
                    type="submit"
                    disabled={!newName.trim()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    Lưu Preset mới
                  </button>
                </div>
              </form>

              <div className="flex flex-col gap-2">
                <span className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">
                  Danh sách Preset ({presets.length})
                </span>
                <div className="flex flex-col gap-2">
                  {presets.map((preset) => {
                    const isActive = preset.id === activePreset.id;
                    return (
                      <div
                        key={preset.id}
                        className={`flex items-center justify-between gap-3 rounded-2xl border p-3 ${
                          isActive
                            ? "border-[#FFD700]/60 bg-[#FFD700]/10"
                            : "border-zinc-800 bg-slate-900/40"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span
                              className="h-3 w-3 shrink-0 rounded-full"
                              style={{
                                backgroundColor:
                                  preset.subtitleStyle.highlightColor || "#FFD700",
                              }}
                            />
                            <span className="truncate text-sm font-semibold text-zinc-100">
                              {preset.name}
                            </span>
                            {preset.isBuiltIn ? (
                              <span className="rounded-md bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
                                Mặc định
                              </span>
                            ) : null}
                          </div>
                          <p className="mt-1 truncate text-[11px] text-zinc-400">
                            {preset.channelHandle} · {preset.defaultHashtags.join(" ")}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleSelectPreset(preset)}
                            className={`rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                              isActive
                                ? "bg-[#22C55E] text-slate-950"
                                : "border border-zinc-700 text-zinc-200 hover:border-[#FFD700]"
                            }`}
                          >
                            {isActive ? "Đang dùng" : "Áp dụng"}
                          </button>
                          {!preset.isBuiltIn ? (
                            <button
                              type="button"
                              onClick={() => deleteCustomBrandPreset(preset.id)}
                              title="Xóa Preset này"
                              className="rounded-xl p-1.5 text-zinc-400 transition hover:bg-rose-500/20 hover:text-rose-300"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 pt-4">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportJson}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-slate-900 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:border-violet-500"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Xuất file (.json)
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-slate-900 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:border-violet-500"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Nhập file (.json)
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) {
                        void handleImportJson(file);
                      }
                      event.target.value = "";
                    }}
                  />
                </div>
                {importError ? (
                  <p className="text-xs text-rose-300">{importError}</p>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
