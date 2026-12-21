import { describe, expect, it } from "vitest";
import { keyAction, type KeyInput } from "./keymap";

const k = (key: string, over: Partial<KeyInput> = {}): KeyInput => ({ key, ctrlKey: false, metaKey: false, altKey: false, inEditable: false, ...over });

describe("keyAction", () => {
  it("maps the documented keys", () => {
    const table: Array<[string, string]> = [
      ["j", "step-next"],
      ["k", "step-prev"],
      ["J", "turn-next"],
      ["K", "turn-prev"],
      ["]", "session-next"],
      ["[", "session-prev"],
      ["ArrowRight", "unfold"],
      ["ArrowLeft", "fold"],
      ["/", "search"],
      ["g", "first"],
      ["G", "last"],
      ["?", "help"],
      ["Escape", "up"],
    ];
    for (const [key, action] of table) expect(keyAction(k(key))).toBe(action);
  });

  it("Ctrl+K and Cmd+K open the palette, even from a text field", () => {
    expect(keyAction(k("k", { ctrlKey: true }))).toBe("palette");
    expect(keyAction(k("K", { metaKey: true, inEditable: true }))).toBe("palette");
  });

  it("Esc works from a text field", () => {
    expect(keyAction(k("Escape", { inEditable: true }))).toBe("up");
  });

  // Negative tests: PASS = exactly null (no action fires).
  it("NEGATIVE: plain keys are ignored while typing", () => {
    expect(keyAction(k("j", { inEditable: true }))).toBeNull();
    // The tree keeps its arrows; every other key works right after a click there.
    expect(keyAction(k("ArrowLeft", { inTree: true }))).toBeNull();
    expect(keyAction(k("g", { inTree: true }))).toBe("first");
    expect(keyAction(k("/", { inEditable: true }))).toBeNull();
  });

  it("NEGATIVE: unmapped keys and modified letters do nothing", () => {
    expect(keyAction(k("x"))).toBeNull();
    expect(keyAction(k("j", { ctrlKey: true }))).toBeNull();
    expect(keyAction(k("k", { ctrlKey: true, altKey: true }))).toBeNull();
  });
});
