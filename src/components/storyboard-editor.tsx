import { CheckCircle2, Film, Images, LoaderCircle, Plus, Square } from "lucide-react";
import { articleHost } from "@/lib/mock-storyboard";
import { styleLabel, voiceLabel } from "@/lib/options";
import {
  WORDS_PER_SECOND,
  type DebateStanceMode,
  type DeepAnalysisReport,
  type FactCheckWarning,
  type HookOption,
  type ProjectConfig,
  type Scene,
} from "@/types/video";
import { DeepAnalysisCard } from "@/components/DeepAnalysisCard";
import { HookSelectorPanel } from "@/components/HookSelectorPanel";
import { PlayerKnowledgeButton } from "@/components/PlayerKnowledgeModal";
import { PronunciationDictionaryButton } from "@/components/pronunciation-dictionary-modal";
import { SceneCard } from "@/components/scene-card";

interface BatchProgress {
  done: number;
  total: number;
}

interface StoryboardEditorProps {
  config: ProjectConfig;
  scenes: Scene[];
  generatingIds: Record<string, boolean>;
  sceneErrors: Record<string, string>;
  batchProgress: BatchProgress | null;
  error?: string | null;
  deepAnalysis?: DeepAnalysisReport | null;
  factCheckWarnings?: FactCheckWarning[];
  autoCorrectedScenesCount?: number;
  onDismissFactCheckWarning?: (sceneId: string, flaggedValue: string) => void;
  rewritingFromAnalysis?: boolean;
  selectedPinnedComment?: string;
  onRewriteFromAnalysis?: () => void;
  onSelectDebateStance?: (stance: DebateStanceMode) => void;
  onSelectPinnedComment?: (comment: string) => void;
  hookOptions?: HookOption[];
  selectedHookId?: string;
  onSelectHook?: (hook: HookOption) => void;
  onHooksRegenerated?: (hooks: HookOption[]) => void;
  onChange: (scenes: Scene[]) => void;
  coverHeadline?: string;
  onCoverHeadlineChange?: (headline: string) => void;
  onRegenerate: (sceneId: string) => void;
  onUploadImage: (sceneId: string, file: File) => void;
  onSearchImages: (sceneId: string, query: string) => Promise<void>;
  onSelectCandidateImage: (sceneId: string, imageUrl: string) => Promise<void>;
  onGenerateAll: () => void;
  onStopGenerateAll: () => void;
  onBack: () => void;
  onRender: () => void;
}

export function StoryboardEditor({
  config,
  scenes,
  generatingIds,
  sceneErrors,
  batchProgress,
  error,
  deepAnalysis,
  factCheckWarnings,
  autoCorrectedScenesCount = 0,
  onDismissFactCheckWarning,
  rewritingFromAnalysis,
  selectedPinnedComment,
  onRewriteFromAnalysis,
  onSelectDebateStance,
  onSelectPinnedComment,
  hookOptions,
  selectedHookId,
  onSelectHook,
  onHooksRegenerated,
  onChange,
  coverHeadline,
  onCoverHeadlineChange,
  onRegenerate,
  onUploadImage,
  onSearchImages,
  onSelectCandidateImage,
  onGenerateAll,
  onStopGenerateAll,
  onBack,
  onRender,
}: StoryboardEditorProps) {
  const total = scenes.reduce((sum, scene) => sum + scene.durationSec, 0);
  const isBatchRunning = batchProgress !== null;
  const allImagesReady =
    scenes.length > 0 && scenes.every((scene) => scene.imageUrl.startsWith("/temp/"));
  const articleSummary = scenes.map((s) => s.narration).join(" ");
  const articleTitle = articleHost(config.url);

  function handleAddScene() {
    const newScene: Scene = {
      id: `scene-custom-${Date.now()}`,
      narration: "",
      imagePrompt: "Dramatic football stadium moment, vertical 9:16, sports photojournalism.",
      imageSearchQuery: articleTitle,
      durationSec: 5,
      customDurationSec: 5,
      imageUrl: "",
      imageSource: "ai",
      audioUrl: "",
      transitionSfx: "whoosh",
    };
    onChange([...scenes, newScene]);
  }

  async function handleSplitScene(
    sceneId: string,
    part1Narration: string,
    part2Narration: string,
    part2ImageSearchQuery: string,
  ) {
    const targetIdx = scenes.findIndex((item) => item.id === sceneId);
    if (targetIdx === -1) {
      return;
    }
    const target = scenes[targetIdx];
    const part1Dur = Math.max(
      3,
      Math.round(part1Narration.trim().split(/\s+/).length / WORDS_PER_SECOND),
    );
    const part2Dur = Math.max(
      3,
      Math.round(part2Narration.trim().split(/\s+/).length / WORDS_PER_SECOND),
    );
    const part2Id = `${target.id}-split-${Date.now().toString(36).slice(-4)}`;

    const part1Scene: Scene = {
      ...target,
      narration: part1Narration,
      durationSec: part1Dur,
      customDurationSec: undefined,
    };
    const part2Scene: Scene = {
      ...target,
      id: part2Id,
      narration: part2Narration,
      durationSec: part2Dur,
      customDurationSec: undefined,
      imageUrl: "",
      imageSource: "ai",
      imageOrientation: undefined,
      imageSearchQuery: part2ImageSearchQuery || part2Narration.slice(0, 80),
      transitionSfx: "whoosh",
    };

    const nextScenes = [
      ...scenes.slice(0, targetIdx),
      part1Scene,
      part2Scene,
      ...scenes.slice(targetIdx + 1),
    ];
    onChange(nextScenes);

    try {
      await onSearchImages(part2Id, part2Scene.imageSearchQuery ?? part2Narration);
    } catch {
      onRegenerate(part2Id);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-4 rounded-3xl border border-zinc-800 bg-zinc-950/70 p-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs tracking-wide text-violet-300 uppercase">Storyboard</p>
          <h2 className="mt-1 text-xl font-semibold text-zinc-50">
            {articleHost(config.url)}
          </h2>
          <p className="mt-2 text-sm text-zinc-400">
            {styleLabel(config.style)} · {voiceLabel(config.voice)} · mục tiêu{" "}
            {config.duration}s
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <p className="rounded-full border border-zinc-800 px-3 py-1.5 text-sm text-zinc-300">
            {scenes.length} cảnh · tổng {total}s
          </p>

          <PronunciationDictionaryButton />
          <PlayerKnowledgeButton />

          <button
            type="button"
            onClick={() =>
              onChange(scenes.map((item) => ({ ...item, transitionSfx: "none" })))
            }
            className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-rose-500/50 hover:text-rose-200"
          >
            🔇 Tắt toàn bộ SFX
          </button>

          <button
            type="button"
            onClick={onGenerateAll}
            disabled={isBatchRunning || allImagesReady}
            className="inline-flex items-center gap-2 rounded-full border border-violet-500/50 bg-violet-500/15 px-3.5 py-1.5 text-sm font-medium text-violet-100 transition hover:border-violet-400 hover:bg-violet-500/25 disabled:cursor-not-allowed disabled:opacity-65"
          >
            {isBatchRunning ? (
              <>
                <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                Đang tạo ảnh ({batchProgress.done}/{batchProgress.total})...
              </>
            ) : allImagesReady ? (
              <>
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" />
                Đã đủ ảnh
              </>
            ) : (
              <>
                <Images className="h-3.5 w-3.5" />
                Tạo tất cả ảnh
              </>
            )}
          </button>

          {isBatchRunning ? (
            <button
              type="button"
              onClick={onStopGenerateAll}
              className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/50 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/25"
            >
              <Square className="h-3 w-3 fill-current" />
              Dừng
            </button>
          ) : null}
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
        >
          {error}
        </p>
      ) : null}

      {autoCorrectedScenesCount > 0 ? (
        <div
          role="status"
          className="rounded-2xl border border-emerald-500/45 bg-emerald-500/15 px-4 py-3 text-sm font-medium text-emerald-200"
        >
          🛡️ AI đã tự rà soát và chuẩn hóa số liệu trên {autoCorrectedScenesCount} cảnh theo đúng nguồn báo gốc
        </div>
      ) : null}

      {factCheckWarnings && factCheckWarnings.length > 0 ? (
        <div
          role="status"
          className="rounded-2xl border border-orange-500/45 bg-orange-500/15 px-4 py-3 text-sm font-medium text-orange-200"
        >
          🛡️ Phát hiện {factCheckWarnings.length} số liệu chưa có trong bài báo gốc — Nên kiểm tra trước khi tạo giọng đọc
        </div>
      ) : null}

      {deepAnalysis ? (
        <DeepAnalysisCard
          report={deepAnalysis}
          rewriting={rewritingFromAnalysis}
          selectedPinnedComment={selectedPinnedComment}
          onRewriteFromAnalysis={onRewriteFromAnalysis}
          onSelectDebateStance={onSelectDebateStance}
          onSelectPinnedComment={onSelectPinnedComment}
        />
      ) : null}

      {onCoverHeadlineChange ? (
        <div className="flex flex-col gap-1.5 rounded-2xl border border-zinc-800 bg-zinc-950/70 p-4">
          <label
            htmlFor="storyboard-cover-headline"
            className="text-xs font-medium tracking-wide text-amber-300 uppercase"
          >
            🖼️ Tiêu đề ảnh bìa Thumbnail (4–6 từ nổi bật)
          </label>
          <input
            id="storyboard-cover-headline"
            type="text"
            maxLength={90}
            value={coverHeadline ?? ""}
            onChange={(event) => onCoverHeadlineChange(event.target.value)}
            placeholder="VD: SAO VIỆT KIỀU GÂY SỐT PHÁP"
            className="rounded-xl border border-zinc-800 bg-slate-950 px-3.5 py-2 text-sm font-semibold text-zinc-100 uppercase outline-none focus:border-amber-400"
          />
        </div>
      ) : null}

      {hookOptions && hookOptions.length > 0 && onSelectHook && onHooksRegenerated ? (
        <HookSelectorPanel
          hookOptions={hookOptions}
          selectedHookId={selectedHookId ?? ""}
          articleTitle={articleHost(config.url)}
          articleSummary={scenes.map((s) => s.narration).join(" ")}
          currentNarration={scenes[0]?.narration ?? ""}
          onSelectHook={onSelectHook}
          onHooksRegenerated={onHooksRegenerated}
        />
      ) : null}

      <div className="flex flex-col gap-4">
        {scenes.map((scene, index) => (
          <SceneCard
            key={scene.id}
            scene={scene}
            index={index}
            regenerating={Boolean(generatingIds[scene.id])}
            error={sceneErrors[scene.id]}
            factCheckWarnings={factCheckWarnings?.filter((w) => w.sceneId === scene.id)}
            onDismissFactCheckWarning={onDismissFactCheckWarning}
            articleTitle={articleTitle}
            articleSummary={articleSummary}
            prevNarration={scenes[index - 1]?.narration}
            nextNarration={scenes[index + 1]?.narration}
            onChange={(next) =>
              onChange(scenes.map((item) => (item.id === next.id ? next : item)))
            }
            onSetCoverScene={(sceneId) =>
              onChange(
                scenes.map((item) => ({
                  ...item,
                  isCoverImage: item.id === sceneId,
                })),
              )
            }
            onRegenerate={onRegenerate}
            onUploadImage={onUploadImage}
            onSearchImages={onSearchImages}
            onSelectCandidateImage={onSelectCandidateImage}
            onSplitScene={handleSplitScene}
          />
        ))}

        <button
          type="button"
          onClick={handleAddScene}
          className="inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-zinc-700 bg-slate-950/60 px-4 py-3 text-xs font-semibold text-zinc-300 transition hover:border-violet-500/60 hover:text-violet-200"
        >
          <Plus className="h-4 w-4" />
          + Thêm cảnh / ảnh mới
        </button>
      </div>

      <div className="sticky bottom-4 flex flex-col gap-3 rounded-3xl border border-zinc-800 bg-slate-950/90 p-3 backdrop-blur sm:flex-row sm:justify-between">
        <button
          type="button"
          onClick={onBack}
          className="rounded-2xl border border-zinc-800 px-4 py-3 text-sm text-zinc-300 transition hover:border-zinc-600"
        >
          Quay lại cấu hình
        </button>
        <button
          type="button"
          onClick={onRender}
          disabled={isBatchRunning}
          className="inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-500 to-indigo-500 px-5 py-3 text-sm font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Film className="h-4 w-4" />
          Bắt đầu tạo Video
        </button>
      </div>
    </div>
  );
}
