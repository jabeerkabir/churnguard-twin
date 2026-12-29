export type UiViewMode = "business" | "technical";

const VIEW_MODE_STORAGE_KEY = "churnguard_ui_view_mode";

export function getInitialViewMode(): UiViewMode {
  try {
    const saved = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY);
    if (saved === "technical" || saved === "business") {
      return saved;
    }
  } catch {
    // Fallback cleanly in restricted frames
  }
  return "business";
}

export function persistViewMode(mode: UiViewMode): void {
  try {
    window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota errors
  }
}
