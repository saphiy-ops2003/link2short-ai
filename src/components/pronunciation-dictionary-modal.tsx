"use client";

import { useState } from "react";
import { BookOpen, Pencil, Plus, Trash2, Volume2, X } from "lucide-react";
import {
  DEFAULT_SPORTS_DICTIONARY,
  TTS_DICTIONARY_STORAGE_KEY,
  normalizeTextForTts,
} from "@/lib/pronunciation-normalizer";

export function readStoredTtsDictionary(): Record<string, string> {
  if (typeof window === "undefined") {
    return {};
  }
  try {
    const raw = window.localStorage.getItem(TTS_DICTIONARY_STORAGE_KEY);
    if (!raw) {
      return {};
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const clean: Record<string, string> = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof val === "string" && key.trim() && val.trim()) {
        clean[key.trim()] = val.trim();
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function saveStoredTtsDictionary(dict: Record<string, string>) {
  try {
    window.localStorage.setItem(TTS_DICTIONARY_STORAGE_KEY, JSON.stringify(dict));
  } catch {
    // ignore storage errors
  }
}

export function PronunciationDictionaryButton() {
  const [open, setOpen] = useState(false);
  const [customDict, setCustomDict] = useState<Record<string, string>>({});
  const [sourceTerm, setSourceTerm] = useState("");
  const [spokenForm, setSpokenForm] = useState("");
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [sampleText, setSampleText] = useState(
    "CLB CAHN thắng kịch tính ở V-League nhờ công của Aymeric và HLV.",
  );
  const [showDefaults, setShowDefaults] = useState(false);

  function openModal() {
    setCustomDict(readStoredTtsDictionary());
    setSourceTerm("");
    setSpokenForm("");
    setEditingKey(null);
    setOpen(true);
  }

  function handleSaveEntry(event: React.FormEvent) {
    event.preventDefault();
    const key = sourceTerm.trim();
    const val = spokenForm.trim();
    if (!key || !val) {
      return;
    }

    const next = { ...customDict };
    if (editingKey && editingKey !== key) {
      delete next[editingKey];
    }
    next[key] = val;
    setCustomDict(next);
    saveStoredTtsDictionary(next);
    setSourceTerm("");
    setSpokenForm("");
    setEditingKey(null);
  }

  function handleEditEntry(key: string, val: string) {
    setEditingKey(key);
    setSourceTerm(key);
    setSpokenForm(val);
  }

  function handleDeleteEntry(key: string) {
    const next = { ...customDict };
    delete next[key];
    setCustomDict(next);
    saveStoredTtsDictionary(next);
    if (editingKey === key) {
      setEditingKey(null);
      setSourceTerm("");
      setSpokenForm("");
    }
  }

  const customEntries = Object.entries(customDict);
  const defaultEntries = Object.entries(DEFAULT_SPORTS_DICTIONARY);
  const previewResult = normalizeTextForTts(sampleText, customDict);

  return (
    <>
      <button
        type="button"
        onClick={openModal}
        className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700 bg-slate-900/80 px-3.5 py-1.5 text-sm font-medium text-zinc-200 transition hover:border-emerald-500/60 hover:text-emerald-200"
      >
        <BookOpen className="h-3.5 w-3.5 text-emerald-400" />
        Từ điển phát âm
      </button>

      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Từ điển phát âm ElevenLabs"
        >
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-zinc-800 bg-slate-950 shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <Volume2 className="h-5 w-5 text-emerald-400" />
                <div>
                  <h3 className="text-base font-semibold text-zinc-50">
                    Từ điển phát âm bóng đá (ElevenLabs)
                  </h3>
                  <p className="text-xs text-zinc-400">
                    Chỉ đổi cách đọc gửi sang ElevenLabs, phụ đề hiển thị vẫn giữ nguyên chính tả gốc.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Đóng từ điển phát âm"
                className="rounded-xl p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-5">
              <form
                onSubmit={handleSaveEntry}
                className="grid gap-2.5 rounded-2xl border border-zinc-800 bg-slate-900/60 p-3.5 sm:grid-cols-[1fr_1fr_auto]"
              >
                <input
                  type="text"
                  value={sourceTerm}
                  onChange={(e) => setSourceTerm(e.target.value)}
                  placeholder="Từ gốc (vd: V-League, CAHN)"
                  maxLength={80}
                  className="rounded-xl border border-zinc-800 bg-slate-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-emerald-500"
                />
                <input
                  type="text"
                  value={spokenForm}
                  onChange={(e) => setSpokenForm(e.target.value)}
                  placeholder="Cách đọc (vd: Vi Lích, Công an Hà Nội)"
                  maxLength={120}
                  className="rounded-xl border border-zinc-800 bg-slate-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-emerald-500"
                />
                <button
                  type="submit"
                  disabled={!sourceTerm.trim() || !spokenForm.trim()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" />
                  {editingKey ? "Cập nhật" : "Thêm"}
                </button>
              </form>

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">
                    Từ điển tùy chỉnh của bạn ({customEntries.length})
                  </span>
                </div>

                {customEntries.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-zinc-800 px-4 py-3 text-xs text-zinc-500">
                    Chưa có từ tùy chỉnh nào. Bạn có thể thêm tên cầu thủ hoặc CLB mới ở trên.
                  </p>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {customEntries.map(([key, val]) => (
                      <div
                        key={key}
                        className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-slate-900/50 px-3.5 py-2 text-sm"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <span className="truncate font-medium text-zinc-100">{key}</span>
                          <span className="text-zinc-500">→</span>
                          <span className="truncate text-emerald-300">{val}</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleEditEntry(key, val)}
                            title="Sửa"
                            className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteEntry(key)}
                            title="Xóa"
                            className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-rose-500/20 hover:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-zinc-800 bg-slate-900/40 p-3.5">
                <p className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">
                  Kiểm tra nhanh phiên âm
                </p>
                <input
                  type="text"
                  value={sampleText}
                  onChange={(e) => setSampleText(e.target.value)}
                  className="mt-2 w-full rounded-xl border border-zinc-800 bg-slate-950 px-3 py-2 text-xs text-zinc-200 outline-none focus:border-violet-500"
                />
                <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                  <span className="font-medium text-emerald-300">ElevenLabs sẽ đọc: </span>
                  {previewResult}
                </p>
              </div>

              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => setShowDefaults((prev) => !prev)}
                  className="flex items-center justify-between rounded-xl border border-zinc-800 bg-slate-900/50 px-3.5 py-2 text-xs font-medium text-zinc-300 hover:border-zinc-700"
                >
                  <span>Từ điển thể thao mặc định ({defaultEntries.length} từ)</span>
                  <span className="text-zinc-500">{showDefaults ? "Thu gọn" : "Xem tất cả"}</span>
                </button>

                {showDefaults ? (
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {defaultEntries.map(([key, val]) => {
                      const overridden = customDict[key];
                      return (
                        <div
                          key={key}
                          className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-slate-950/80 px-3 py-1.5 text-xs"
                        >
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate font-medium text-zinc-200">{key}</span>
                            <span className="text-zinc-600">→</span>
                            <span className="truncate text-amber-300">
                              {overridden ?? val}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleEditEntry(key, overridden ?? val)}
                            title="Ghi đè cách đọc"
                            className="shrink-0 rounded px-1.5 py-0.5 text-[11px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                          >
                            Sửa
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
