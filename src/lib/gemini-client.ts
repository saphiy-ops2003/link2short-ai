import { ApiError, GoogleGenAI } from "@google/genai";

export type GeminiTaskTier = "balanced" | "fast";

export interface GeminiModelResolution {
  models: string[];
  keyInvalid: boolean;
}

const DEFAULT_BALANCED_MODELS = [
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
] as const;
const DEFAULT_FAST_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-3.8-flash",
] as const;

const CACHE_TTL_MS = 30 * 60 * 1000;
const INVALID_KEY_CACHE_TTL_MS = 60 * 1000;
const LIST_MODELS_TIMEOUT_MS = 4000;

const EXCLUDED_MODEL_PATTERN =
  /embedding|imagen|veo|tts|audio|live|robotics|aqa|computer-use|image/i;

interface CachedResolution {
  discoveredModels: string[];
  keyInvalid: boolean;
  expiresAt: number;
}

const resolutionCache = new Map<string, CachedResolution>();

function getCacheKey(apiKey: string): string {
  return `${apiKey.slice(0, 8)}:${apiKey.slice(-4)}:${apiKey.length}`;
}

export function isGeminiApiKeyError(error: unknown): boolean {
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 403) {
      return true;
    }
    if (/API key|API_KEY_INVALID/i.test(error.message)) {
      return true;
    }
  }
  if (error instanceof Error && /API key not valid|API_KEY_INVALID/i.test(error.message)) {
    return true;
  }
  return false;
}

export function isGeminiModelUnavailableError(error: unknown): boolean {
  if (isGeminiApiKeyError(error)) {
    return false;
  }
  return error instanceof ApiError && (error.status === 404 || error.status === 400);
}

export function supportsThinkingBudgetZero(model: string): boolean {
  return /gemini-(?:2\.5|3\.)/i.test(model) && !/pro|lite/i.test(model);
}

function parseGeminiVersion(name: string): number {
  const match = name.match(/gemini-(\d+(?:\.\d+)?)/i);
  return match ? Number.parseFloat(match[1]) : 0;
}

function scoreModelForTier(name: string, tier: GeminiTaskTier): number {
  const version = parseGeminiVersion(name);
  let score = version * 100;

  const isLite = /lite/i.test(name);
  const isFlash = /flash/i.test(name);
  const isPro = /\bpro\b|-pro/i.test(name);

  if (tier === "fast") {
    if (isFlash && isLite) score += 50;
    else if (isFlash) score += 35;
    else if (isPro) score += 10;
  } else {
    if (isFlash && !isLite) score += 50;
    else if (isFlash && isLite) score += 30;
    else if (isPro) score += 20;
  }

  if (/preview|exp/i.test(name)) score -= 12;
  if (/thinking/i.test(name)) score -= 25;

  return score;
}

function rankModels(models: string[], tier: GeminiTaskTier): string[] {
  return [...models].sort((a, b) => scoreModelForTier(b, tier) - scoreModelForTier(a, tier));
}

function buildFinalModelList(
  discovered: string[],
  tier: GeminiTaskTier,
): string[] {
  const envOverride =
    tier === "fast"
      ? process.env.GEMINI_MODEL_FAST?.trim()
      : process.env.GEMINI_MODEL_PRIMARY?.trim();

  const defaults = tier === "fast" ? DEFAULT_FAST_MODELS : DEFAULT_BALANCED_MODELS;
  const rankedDiscovered = rankModels(discovered, tier).slice(0, 2);

  const merged = [
    ...(envOverride ? [envOverride] : []),
    ...rankedDiscovered,
    ...defaults,
  ];

  return Array.from(new Set(merged)).slice(0, 5);
}

/**
 * Resolves the best available Gemini models for a task tier.
 * Automatically discovers accessible models via `ai.models.list()` (cached)
 * and fails fast if the API key is invalid.
 */
export async function resolveGeminiModels(
  ai: GoogleGenAI,
  apiKey: string,
  tier: GeminiTaskTier = "balanced",
): Promise<GeminiModelResolution> {
  const cacheKey = getCacheKey(apiKey);
  const now = Date.now();
  const cached = resolutionCache.get(cacheKey);

  if (cached && cached.expiresAt > now) {
    if (cached.keyInvalid) {
      return { models: [], keyInvalid: true };
    }
    return {
      models: buildFinalModelList(cached.discoveredModels, tier),
      keyInvalid: false,
    };
  }

  try {
    const pager = await ai.models.list({
      config: {
        pageSize: 100,
        abortSignal: AbortSignal.timeout(LIST_MODELS_TIMEOUT_MS),
      },
    });

    const discovered: string[] = [];
    for await (const model of pager) {
      const rawName = model.name?.replace(/^models\//, "").trim() ?? "";
      if (!rawName.startsWith("gemini-")) continue;
      if (EXCLUDED_MODEL_PATTERN.test(rawName)) continue;
      if (
        Array.isArray(model.supportedActions) &&
        model.supportedActions.length > 0 &&
        !model.supportedActions.includes("generateContent")
      ) {
        continue;
      }
      discovered.push(rawName);
    }

    resolutionCache.set(cacheKey, {
      discoveredModels: discovered,
      keyInvalid: false,
      expiresAt: now + CACHE_TTL_MS,
    });

    return {
      models: buildFinalModelList(discovered, tier),
      keyInvalid: false,
    };
  } catch (error) {
    if (isGeminiApiKeyError(error)) {
      console.warn("[gemini] API key invalid during model discovery; skipping Gemini.");
      resolutionCache.set(cacheKey, {
        discoveredModels: [],
        keyInvalid: true,
        expiresAt: now + INVALID_KEY_CACHE_TTL_MS,
      });
      return { models: [], keyInvalid: true };
    }

    // Network/timeout on models.list() -> fall back to static defaults
    return {
      models: buildFinalModelList([], tier),
      keyInvalid: false,
    };
  }
}
