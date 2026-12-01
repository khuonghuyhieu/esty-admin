export interface NameValue { displayName: string; revision: number }
export interface SettingsState {
  base: NameValue;
  draft: string;
  phase: "pristine" | "dirty" | "saving" | "saved" | "invalid" | "conflict" | "unknown" | "denied";
  latest: NameValue | null;
}
export type SettingsEvent =
  | { type: "edit"; value: string }
  | { type: "saving" | "invalid" | "conflict" | "unknown" | "denied" }
  | { type: "saved" | "latest"; value: NameValue }
  | { type: "reapply" | "discard" };

export function initialSettings(value: NameValue): SettingsState {
  return { base: value, draft: value.displayName, phase: "pristine", latest: null };
}
export function settingsTransition(state: SettingsState, event: SettingsEvent): SettingsState {
  switch (event.type) {
    case "edit": return { ...state, draft: event.value, phase: ["conflict", "unknown", "denied"].includes(state.phase) ? state.phase : "dirty" };
    case "saving": case "invalid": case "conflict": case "unknown": case "denied": return { ...state, phase: event.type, latest: null };
    case "saved": return { base: event.value, draft: event.value.displayName, phase: "saved", latest: null };
    case "latest":
      if (state.phase === "pristine") return initialSettings(event.value);
      return { ...state, latest: event.value };
    case "reapply": return state.latest ? { ...state, base: state.latest, phase: "dirty", latest: null } : state;
    case "discard": return state.latest ? initialSettings(state.latest) : initialSettings(state.base);
  }
}
