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
  /** Focus is in a text field, tree or menu that handles its own keys. */
  inEditable: boolean;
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
  return PLAIN[e.key] ?? null;
}

export function isEditableTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable) return true;
  const tag = t.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return Boolean(t.closest("[role=tree],[role=menu],[role=dialog]"));
}
