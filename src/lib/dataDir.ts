import { join } from "path";
import { existsSync, mkdirSync } from "fs";

/**
 * Where runtime state lives (caches, the AI portfolio, the daily-brief
 * memory). Defaults to the app folder, which Render wipes on every deploy.
 * Set DATA_DIR to a mounted Render Disk (e.g. /var/data) to keep it.
 */
export function dataPath(name: string): string {
  const dir = process.env.DATA_DIR || process.cwd();
  if (process.env.DATA_DIR && !existsSync(dir)) {
    try { mkdirSync(dir, { recursive: true }); } catch { /* fall through */ }
  }
  return join(dir, name);
}
