export const DEEP_ANALYSIS_STORAGE_KEY = "link2short_deep_analysis_enabled";

export function readStoredDeepAnalysisEnabled(): boolean {
  if (typeof window === "undefined") {
    return true;
  }
  try {
    const raw = window.localStorage.getItem(DEEP_ANALYSIS_STORAGE_KEY);
    if (raw === "false") {
      return false;
    }
    return true;
  } catch {
    return true;
  }
}

export function saveStoredDeepAnalysisEnabled(enabled: boolean): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(DEEP_ANALYSIS_STORAGE_KEY, enabled ? "true" : "false");
  } catch {
    // ignore storage quota errors
  }
}
