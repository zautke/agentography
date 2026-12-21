/** Global keyboard map (W7). Pure: key event in, action out. */

export type KeyAction =
  | "step-next"
  | "step-prev"
  | "turn-next"
  | "turn-prev"
  | "session-next"
  | "session-prev"
  | "fold"
  | "unfold"
  | "search"
  | "palette"
  | "first"
  | "last"
  | "up"
  | "help";

export interface KeyInput {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  /** Focus is in a text field, menu or dialog that handles its own keys. */
  inEditable: boolean;
  /** Focus is in the sidebar tree, which owns the arrow keys only: clicking a
   *  conversation leaves focus there, and j/k/g must work right after. */
  inTree?: boolean;
}

export const KEY_HELP: ReadonlyArray<[string, string]> = [
  ["j / k", "next / previous step"],
  ["J / K", "next / previous turn"],
  ["] / [", "next / previous conversation"],
  ["→ / ←", "unfold / fold the selected step"],
  ["g / G", "first / last step"],
  ["/", "search conversations"],
  ["Ctrl+K", "command palette"],
  ["Esc", "go up one level"],
  ["?", "this help"],
];

const PLAIN: Record<string, KeyAction> = {
  j: "step-next",
  k: "step-prev",
  J: "turn-next",
  K: "turn-prev",
  "]": "session-next",
  "[": "session-prev",
  ArrowRight: "unfold",
  ArrowLeft: "fold",
  "/": "search",
  g: "first",
  G: "last",
  "?": "help",
};

export function keyAction(e: KeyInput): KeyAction | null {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") return "palette";
  if (e.key === "Escape") return "up"; // Esc also leaves a text field
  if (e.inEditable || e.ctrlKey || e.metaKey || e.altKey) return null;
  if (e.inTree && e.key.startsWith("Arrow")) return null;
  return PLAIN[e.key] ?? null;
}

export interface LensNavTarget {
  step: (delta: 1 | -1) => void;
  turn: (delta: 1 | -1) => void;
  edge: (which: "first" | "last") => void;
  fold: (open: boolean) => void;
}

/** Runs a lens-scoped action on the active lens. Returns whether it handled
 *  the action (false: not a lens action, or no lens registered). */
export function runLensAction(action: KeyAction | null, nav: LensNavTarget | null): boolean {
  if (!action || !nav) return false;
  switch (action) {
    case "step-next":
    case "step-prev":
      nav.step(action === "step-next" ? 1 : -1);
      return true;
    case "turn-next":
    case "turn-prev":
      nav.turn(action === "turn-next" ? 1 : -1);
      return true;
    case "first":
    case "last":
      nav.edge(action);
      return true;
    case "fold":
    case "unfold":
      nav.fold(action === "unfold");
      return true;
    default:
      return false;
  }
}

export function isEditableTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable) return true;
  const tag = t.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return Boolean(t.closest("[role=menu],[role=dialog]"));
}
