/**
 * Node-side path anchors.
 * This file is only imported from the Node entry/scripts — never from worker code.
 * Anchoring to the project root makes every cwd produce identical paths.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

/** apps/server/src (dev) or apps/server/dist (prod) → repository root. */
export const PROJECT_ROOT = path.resolve(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
);

/** Resolve a config path (relative or absolute) against the project root. */
export function resolveRoot(p: string): string {
  return path.isAbsolute(p) ? p : path.resolve(PROJECT_ROOT, p);
}
