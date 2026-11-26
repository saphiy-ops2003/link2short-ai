"use client";

import { useEffect, useState } from "react";
import {
  Check,
  LoaderCircle,
  Pencil,
  RefreshCw,
  Search,
  UserCheck,
  X,
} from "lucide-react";
import type { PlayerProfileRecord } from "@/types/video";

export function PlayerKnowledgeButton() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700 bg-slate-900/80 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-emerald-500/60 hover:text-emerald-100"
      >
        <span>🗂️ Hồ sơ Cầu thủ</span>
      </button>
      {open ? <PlayerKnowledgeModal onClose={() => setOpen(false)} /> : null}
    </>
  );
}

interface PlayerKnowledgeModalProps {
  onClose: () => void;
}

export function PlayerKnowledgeModal({ onClose }: PlayerKnowledgeModalProps) {
  const [profiles, setProfiles] = useState<PlayerProfileRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<PlayerProfileRecord | null>(null);
  const [query, setQuery] = useState("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/player-profiles", { cache: "no-store" })
      .then((res) => res.json().then((data: { profiles?: PlayerProfileRecord[] }) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (active && ok && Array.isArray(data.profiles)) {
          setProfiles(data.profiles);
        }
      })
      .catch(() => {
        if (active) {
          setStatusMessage("Không tải được danh sách hồ sơ cầu thủ.");
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSyncFromOutputs() {
    setSyncing(true);
    setStatusMessage(null);
    try {
      const res = await fetch("/api/player-profiles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "sync" }),
      });
      const data = (await res.json()) as {
        syncedFiles?: number;
        profiles?: PlayerProfileRecord[];
        error?: string;
      };
      if (!res.ok) {
        setStatusMessage(data.error ?? "Đồng bộ thất bại.");
        return;
      }
      if (Array.isArray(data.profiles)) {
        setProfiles(data.profiles);
      }
      setStatusMessage(
        `Đã quét ${data.syncedFiles ?? 0} video lịch sử, tổng ${data.profiles?.length ?? 0} hồ sơ cầu thủ.`,
      );
    } catch {
      setStatusMessage("Không thể đồng bộ từ lịch sử video.");
    } finally {
      setSyncing(false);
    }
  }

  async function handleSaveEdit() {
    if (!draft) {
      return;
    }
    setSavingId(draft.id);
    setStatusMessage(null);
    try {
      const res = await fetch("/api/player-profiles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update", profile: draft }),
      });
      const data = (await res.json()) as {
        profiles?: PlayerProfileRecord[];
        error?: string;
      };
      if (!res.ok) {
        setStatusMessage(data.error ?? "Không lưu được chỉnh sửa.");
        return;
      }
      if (Array.isArray(data.profiles)) {
        setProfiles(data.profiles);
      }
      setEditingId(null);
      setDraft(null);
      setStatusMessage(`Đã cập nhật hồ sơ chuẩn cho ${draft.displayName}.`);
    } catch {
      setStatusMessage("Không thể lưu hồ sơ cầu thủ.");
    } finally {
      setSavingId(null);
    }
  }

  const filtered = profiles.filter((p) => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return true;
    }
    return (
      p.displayName.toLowerCase().includes(q) ||
      p.aliases.some((a) => a.toLowerCase().includes(q)) ||
      (p.currentClub ?? "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-zinc-800 bg-slate-950 shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <UserCheck className="h-5 w-5 text-emerald-400" />
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">
                Kho Hồ sơ Cầu thủ (Player Knowledge Base)
              </h3>
              <p className="text-xs text-zinc-400">
                Dữ liệu chuẩn giúp AI giữ nhất quán năm sinh, CLB, pháp lý và mạch tin qua nhiều video.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ"
            className="rounded-xl border border-zinc-800 p-1.5 text-zinc-400 transition hover:border-zinc-600 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-zinc-800/80 bg-zinc-950/60 px-5 py-3">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Tìm theo tên cầu thủ hoặc CLB..."
              className="w-full rounded-xl border border-zinc-800 bg-slate-950 py-1.5 pr-3 pl-8 text-xs text-zinc-100 outline-none focus:border-emerald-500"
            />
          </div>

          <button
            type="button"
            onClick={() => {
              void handleSyncFromOutputs();
            }}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-200 transition hover:bg-emerald-500/25 disabled:opacity-60"
          >
            {syncing ? (
              <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            {syncing ? "Đang đồng bộ..." : "🔄 Đồng bộ từ lịch sử video"}
          </button>
        </div>

        {statusMessage ? (
          <div className="border-b border-zinc-800/80 bg-emerald-950/20 px-5 py-2 text-xs text-emerald-200">
            {statusMessage}
          </div>
        ) : null}

        <div className="flex-1 overflow-y-auto p-5">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-zinc-400">
              <LoaderCircle className="h-4 w-4 animate-spin" />
              Đang tải hồ sơ cầu thủ...
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-800 p-8 text-center text-xs text-zinc-400">
              Chưa có hồ sơ cầu thủ nào. Bấm{" "}
              <strong className="text-emerald-300">🔄 Đồng bộ từ lịch sử video</strong> để trích xuất tự động từ các video đã xuất.
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {filtered.map((player) => {
                const isEditing = editingId === player.id && draft !== null;
                return (
                  <div
                    key={player.id}
                    className="rounded-2xl border border-zinc-800 bg-zinc-950/70 p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-semibold text-zinc-100">
                          {player.displayName}
                        </h4>
                        <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] text-zinc-400">
                          {player.birthYear ? (
                            <span className="rounded-md bg-slate-900 px-2 py-0.5">
                              SN: {player.birthYear}
                            </span>
                          ) : null}
                          {player.origin ? (
                            <span className="rounded-md bg-emerald-950/60 px-2 py-0.5 text-emerald-300">
                              {player.origin}
                            </span>
                          ) : null}
                          {player.position ? (
                            <span className="rounded-md bg-slate-900 px-2 py-0.5">
                              {player.position}
                            </span>
                          ) : null}
                          {player.currentClub ? (
                            <span className="rounded-md bg-slate-900 px-2 py-0.5">
                              CLB: {player.currentClub}
                            </span>
                          ) : null}
                          <span className="rounded-md bg-violet-950/60 px-2 py-0.5 text-violet-300">
                            {player.appearances.length} video đã xuất
                          </span>
                        </div>
                      </div>

                      {!isEditing ? (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(player.id);
                            setDraft({ ...player });
                          }}
                          className="inline-flex items-center gap-1 rounded-xl border border-zinc-700 px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition hover:border-violet-500 hover:text-white"
                        >
                          <Pencil className="h-3 w-3" />
                          Chỉnh sửa chuẩn
                        </button>
                      ) : null}
                    </div>

                    {player.legalStatus && !isEditing ? (
                      <p className="mt-2 rounded-xl border border-emerald-500/20 bg-emerald-950/15 px-3 py-1.5 text-[11px] text-emerald-200">
                        <strong>Pháp lý:</strong> {player.legalStatus}
                      </p>
                    ) : null}

                    {isEditing && draft ? (
                      <div className="mt-3 grid gap-2.5 border-t border-zinc-800 pt-3 text-xs sm:grid-cols-2">
                        <label className="flex flex-col gap-1">
                          <span className="text-[11px] text-zinc-400">Năm sinh</span>
                          <input
                            type="text"
                            value={draft.birthYear ?? ""}
                            onChange={(e) =>
                              setDraft({ ...draft, birthYear: e.target.value || undefined })
                            }
                            placeholder="VD: 2003"
                            className="rounded-xl border border-zinc-700 bg-slate-950 px-2.5 py-1.5 text-xs text-zinc-100"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="text-[11px] text-zinc-400">Quê quán / Dòng máu</span>
                          <input
                            type="text"
                            value={draft.origin ?? ""}
                            onChange={(e) =>
                              setDraft({ ...draft, origin: e.target.value || undefined })
                            }
                            placeholder="VD: Việt - Pháp"
                            className="rounded-xl border border-zinc-700 bg-slate-950 px-2.5 py-1.5 text-xs text-zinc-100"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="text-[11px] text-zinc-400">Vị trí</span>
                          <input
                            type="text"
                            value={draft.position ?? ""}
                            onChange={(e) =>
                              setDraft({ ...draft, position: e.target.value || undefined })
                            }
                            placeholder="VD: tiền vệ công"
                            className="rounded-xl border border-zinc-700 bg-slate-950 px-2.5 py-1.5 text-xs text-zinc-100"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="text-[11px] text-zinc-400">CLB hiện tại</span>
                          <input
                            type="text"
                            value={draft.currentClub ?? ""}
                            onChange={(e) =>
                              setDraft({ ...draft, currentClub: e.target.value || undefined })
                            }
                            placeholder="VD: Công An Hà Nội"
                            className="rounded-xl border border-zinc-700 bg-slate-950 px-2.5 py-1.5 text-xs text-zinc-100"
                          />
                        </label>
                        <label className="flex flex-col gap-1 sm:col-span-2">
                          <span className="text-[11px] text-zinc-400">
                            Tình trạng quốc tịch / Điều kiện FIFA
                          </span>
                          <input
                            type="text"
                            value={draft.legalStatus ?? ""}
                            onChange={(e) =>
                              setDraft({ ...draft, legalStatus: e.target.value || undefined })
                            }
                            placeholder="VD: Đã có quốc tịch Việt Nam, đủ điều kiện lên ĐTQG"
                            className="rounded-xl border border-zinc-700 bg-slate-950 px-2.5 py-1.5 text-xs text-zinc-100"
                          />
                        </label>
                        <div className="flex items-center justify-end gap-2 sm:col-span-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(null);
                              setDraft(null);
                            }}
                            className="rounded-xl border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300"
                          >
                            Hủy
                          </button>
                          <button
                            type="button"
                            disabled={savingId === player.id}
                            onClick={() => {
                              void handleSaveEdit();
                            }}
                            className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-60"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Lưu chuẩn gốc
                          </button>
                        </div>
                      </div>
                    ) : null}

                    {player.appearances.length > 0 ? (
                      <div className="mt-2.5 border-t border-zinc-800/70 pt-2">
                        <p className="text-[11px] font-medium text-zinc-400">
                          Video cũ đã làm:
                        </p>
                        <ul className="mt-1 flex flex-col gap-1">
                          {player.appearances.slice(0, 4).map((app) => (
                            <li
                              key={app.basename}
                              className="text-[11px] text-zinc-300"
                            >
                              <span className="text-zinc-500">
                                [{app.createdAt.slice(0, 10)}]
                              </span>{" "}
                              {app.title}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
