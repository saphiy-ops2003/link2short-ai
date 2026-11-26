export const MAX_SINGLE_IMAGE_SECONDS = 6.5;
export const WORDS_PER_SECOND = 4.3;

export type VideoDuration = number;

export type AutoDurationStrategy = "ai-recommended" | "fast" | "detailed";

export interface DurationOption {
  id: "short" | "standard" | "deep";
  label: string;
  seconds: number;
  estimatedScenes: number;
  description: string;
  recommended: boolean;
  disabled?: boolean;
  disabledReason?: string;
}

export interface SeriesPartPlan {
  partNumber: 1 | 2;
  title: string;
  focusSummary: string;
  durationSec: number;
  transitionHook: string;
}

export interface SeriesProposal {
  isRecommended: boolean;
  reason: string;
  part1: SeriesPartPlan;
  part2: SeriesPartPlan;
}

export interface DurationEstimateResult {
  title: string;
  wordCount: number;
  imageCount: number;
  richnessLevel: "tin-nhanh" | "tieu-chuan" | "chuyen-sau";
  analysisNote: string;
  options: DurationOption[];
  seriesProposal?: SeriesProposal;
}

export type HookAngle = "curiosity" | "shock-stat" | "controversy" | "story-twist";

export interface HookOption {
  id: string;
  angle: HookAngle;
  angleLabel: string;
  spokenHook: string;
  visualBannerText: string;
  coverHeadline: string;
  hookScore: number;
}

export type SceneTransitionType =
  | "crossfade"
  | "zoom-punch"
  | "slide-left"
  | "flash-cut"
  | "none";

export type SceneMotionType =
  | "auto-alternate"
  | "zoom-in"
  | "zoom-out"
  | "pan-horizontal"
  | "impact-punch"
  | "none";

export interface VideoEffectsConfig {
  topBannerBadge?: string;
  topBannerText?: string;
  progressBarColor?: string;
  transitionType?: SceneTransitionType;
  transitionDurationFrames?: number;
  motionPreset?: SceneMotionType;
  enableImpactPunch?: boolean;
}

export type VideoEffectConfig = VideoEffectsConfig;

export const DEFAULT_VIDEO_EFFECTS: VideoEffectsConfig = {
  transitionType: "zoom-punch",
  transitionDurationFrames: 18,
  motionPreset: "auto-alternate",
  enableImpactPunch: true,
};

export type BgmMood =
  | "breaking-tense"
  | "heroic-inspiring"
  | "analytical-chill"
  | "none";

export interface AudioEffectConfig {
  enableBgm: boolean;
  bgmTrackId: string;
  customBgmUrl?: string;
  bgmVolume: number;
  enableDucking: boolean;
  duckingLevel: number;
  enableAutoSfx?: boolean;
  masterSfxVolume?: number;
  voiceSpeed?: number;
  lockImageToAudioDuration?: boolean;
  enableAutoAudioDucking?: boolean;
  bgmBaseVolume?: number;
  bgmDuckedVolume?: number;
  bgmMood?: BgmMood;
}

export const DEFAULT_AUDIO_EFFECTS: AudioEffectConfig = {
  enableBgm: true,
  bgmTrackId: "epic-news",
  bgmVolume: 0.35,
  enableDucking: true,
  duckingLevel: 0.22,
  enableAutoSfx: true,
  masterSfxVolume: 0.45,
  voiceSpeed: 1.0,
  lockImageToAudioDuration: true,
  enableAutoAudioDucking: true,
  bgmBaseVolume: 0.24,
  bgmDuckedVolume: 0.06,
  bgmMood: "breaking-tense",
};

export type VideoStyle =
  | "news-flash"
  | "cinematic"
  | "illustration-3d"
  | "psychology";

export type VoiceId = "ngoc-anh" | "minh-khoa" | "lan-chi" | "hoang-long";

export type TtsProvider = "f5-tts" | "elevenlabs";

export interface ProjectConfig {
  url: string;
  duration: VideoDuration;
  style: VideoStyle;
  voice: VoiceId;
}

export interface WordTiming {
  word: string;
  startSec: number;
  endSec: number;
}

export type ImageSource = "article" | "web-search" | "ai" | "upload";

export type ImageOrientation = "vertical" | "square" | "landscape";

export type SfxType = "none" | "impact" | "whoosh" | "riser" | "whistle";

export interface WebImageCandidate {
  url: string;
  width: number;
  height: number;
  aspectRatio: number;
  orientation: ImageOrientation;
  score: number;
  title?: string;
}

export interface VerifiedSourceItem {
  title: string;
  source: string;
  url: string;
}

export type DebateStanceMode = "balanced" | "pro-lean" | "con-lean";

export interface DebateSideDetail {
  label: string;
  arguments: string[];
  keyEvidence: string;
}

export interface DebateAnalysis {
  centralQuestion: string;
  proSide: DebateSideDetail;
  conSide: DebateSideDetail;
  selectedStance: DebateStanceMode;
  debatePinnedComments: string[];
}

export interface DeepAnalysisReport {
  coreAngle: string;
  tacticalFit: string;
  vietKieuLegalStatus: string | null;
  debateAngles: {
    proSide: string;
    conSide: string;
  };
  debateAnalysis?: DebateAnalysis;
  verifiedFacts: string[];
  sourcesUsed: VerifiedSourceItem[];
}

export interface SceneOverlayCard {
  type?: "player-profile" | "stat";
  label: string;
  value: string;
  headline?: string;
  subline?: string;
}

export interface FactCheckWarning {
  sceneId: string;
  sceneIndex: number;
  flaggedValue: string;
  contextSnippet: string;
  reason: string;
}

export interface PlayerVideoAppearance {
  basename: string;
  title: string;
  createdAt: string;
  keyAngle: string;
}

export interface PlayerProfileRecord {
  id: string;
  displayName: string;
  aliases: string[];
  birthYear?: string;
  origin?: string;
  position?: string;
  currentClub?: string;
  legalStatus?: string;
  appearances: PlayerVideoAppearance[];
  updatedAt: string;
}

export interface Scene {
  id: string;
  narration: string;
  imagePrompt: string;
  imageSearchQuery?: string;
  candidateImages?: WebImageCandidate[];
  durationSec: number;
  durationInFrames?: number;
  imageUrl: string;
  imageSource?: ImageSource;
  imageOrientation?: ImageOrientation;
  audioUrl: string;
  wordTimings?: WordTiming[];
  transitionSfx?: SfxType;
  sfxVolume?: number;
  motionType?: SceneMotionType;
  transitionType?: SceneTransitionType;
  customDurationSec?: number;
  audioDurationSec?: number;
  tailPauseSec?: number;
  secondaryImageUrl?: string;
  isCoverImage?: boolean;
  isAutoGeneratedNarration?: boolean;
  overlayCard?: SceneOverlayCard | null;
}

export type RenderStepKey = "images" | "voice" | "compose";

export type SubtitleVisualPreset = "hormozi-bounce" | "pill-box" | "clean-stroke";
export type ProgressBarPosition = "top" | "bottom-safe" | "hidden";

export interface SubtitleStyle {
  fontId: string;
  fontSize: number;
  highlightColor: string;
  uppercase: boolean;
  enabled?: boolean;
  presetMode?: SubtitleVisualPreset;
  fontFamily?: string;
  wordsPerGroup?: number;
  bottomOffset?: number;
  textColor?: string;
  activeScale?: number;
  showProgressBar?: boolean;
  progressBarPosition?: ProgressBarPosition;
  progressBarColor?: string;
  progressBarHeight?: number;
  showSceneTicks?: boolean;
}

export type SubtitleStyleConfig = SubtitleStyle;

export interface BrandPreset {
  id: string;
  name: string;
  isBuiltIn?: boolean;
  channelHandle: string;
  defaultHashtags: string[];
  voiceId?: string;
  subtitleStyle: SubtitleStyleConfig;
  watermark: WatermarkConfig;
  audioEffects: AudioEffectConfig;
  videoEffects: VideoEffectsConfig;
  updatedAt: number;
}

export interface WatermarkConfig {
  enabled: boolean;
  type: "text" | "image";
  text: string;
  imageUrl?: string;
  position: "top-left" | "top-right" | "bottom-left" | "bottom-right";
  opacity: number;
  size: number;
}

export const DEFAULT_WATERMARK_CONFIG: WatermarkConfig = {
  enabled: true,
  type: "text",
  text: "@hongbiensanco",
  position: "top-right",
  opacity: 0.75,
  size: 34,
};

export interface SocialCopy {
  hooks: string[];
  caption: string;
  hashtags: string[];
  pinnedComment?: string;
}

export interface RenderExport {
  jobId: string;
  videoUrl: string;
  srtUrl: string;
  coverUrl?: string;
}

export type RenderStepState = "pending" | "running" | "done";

export interface RenderStep {
  key: RenderStepKey;
  label: string;
  state: RenderStepState;
}

export interface RenderStatus {
  progress: number;
  currentStep: RenderStepKey | "done";
  message: string;
  steps: RenderStep[];
}

export interface DailyScheduleConfig {
  enabled: boolean;
  timeSlots: string[];
  videosPerSlot: number;
  nicheStrategy: "viet-kieu-first" | "all-trending";
  durationStrategy: "ai-recommended" | "fast-40s" | "deep-75s";
  presetId: string;
  minElevenLabsCredits: number;
}

export interface SchedulerRunArticle {
  title: string;
  url: string;
  jobId?: string;
}

export interface SchedulerRunLog {
  id: string;
  triggeredAt: string;
  triggerType: "scheduled" | "manual-test";
  slotTime: string;
  status: "running" | "completed" | "skipped" | "failed";
  message: string;
  articles: SchedulerRunArticle[];
}

export interface ApiServiceHealth {
  keyName: string;
  label: string;
  configured: boolean;
  maskedKey: string;
  liveStatus: "ok" | "error" | "untested";
  message: string;
}

export interface ElevenLabsQuotaInfo {
  available: boolean;
  tier: string;
  characterCount: number;
  characterLimit: number;
  remainingCharacters: number;
  estimatedRemainingVideos: number;
  nextResetDate: string | null;
  error?: string;
}

export interface StorageHealthInfo {
  tempFileCount: number;
  tempSizeBytes: number;
  outputVideoCount: number;
  outputSizeBytes: number;
  hasActiveRenderJob: boolean;
  ffmpegAvailable: boolean;
}

export interface SystemHealthReport {
  checkedAt: string;
  overallStatus: "healthy" | "warning" | "critical";
  elevenLabs: ElevenLabsQuotaInfo;
  services: ApiServiceHealth[];
  storage: StorageHealthInfo;
}

export interface TrendingNewsItem {
  title: string;
  link: string;
  url?: string;
  summary: string;
  thumbnail?: string;
  source: string;
  publishedAt: number;
  nicheTag?: "viet-kieu" | "general";
  priorityScore?: number;
}

export interface EditorialScoreBreakdown {
  totalScore: number;
  nicheRelevance: number;
  debatePotential: number;
  novelty: number;
  dataDensity: number;
  reason: string;
  recommendedStance: DebateStanceMode;
}

export interface NewsStoryCluster {
  clusterId: string;
  primaryArticle: TrendingNewsItem;
  relatedArticles: TrendingNewsItem[];
  allSources: VerifiedSourceItem[];
  editorialScore: EditorialScoreBreakdown;
}
