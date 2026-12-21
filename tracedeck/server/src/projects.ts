// Project = git root of a session's first cwd, with `.worktrees/<name>` folded
// into the repository that holds it (S1). Paths recorded on the host may not
// exist inside the container, so a cwd that cannot be walked is its own root.
import { existsSync } from "node:fs";
import path from "node:path";

const cache = new Map<string, string>();

/** Forward slashes, no trailing slash, lowercase drive letter: one id for the
 *  spellings Windows treats as the same path. */
export function normalizeRoot(p: string): string {
  let s = p.replace(/\\/g, "/").replace(/\/+$/, "");
  if (/^[A-Za-z]:/.test(s)) s = s[0]!.toLowerCase() + s.slice(1);
  return s || "/";
}

export function projectRootOf(cwd: string): string {
  const hit = cache.get(cwd);
  if (hit !== undefined) return hit;
  const norm = normalizeRoot(cwd);
  const wt = norm.indexOf("/.worktrees/");
  let root = wt >= 0 ? norm.slice(0, wt) : norm;
  if (wt < 0) {
    // Walk up to the nearest directory holding .git (a dir, or a worktree's file).
    const native = path.isAbsolute(cwd) ? path.resolve(cwd) : null;
    for (let d = native; d; ) {
      if (existsSync(path.join(d, ".git"))) {
        root = normalizeRoot(d);
        break;
      }
      const up = path.dirname(d);
      d = up === d ? null : up;
    }
  }
  cache.set(cwd, root);
  return root;
}
