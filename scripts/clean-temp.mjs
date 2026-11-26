import { rmSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const targets = [
  path.join(root, ".next"),
  path.join(root, ".remotion-tmp"),
  path.join(root, "public", "temp"),
];

for (const target of targets) {
  try {
    rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 });
  } catch {
    // ignore locked files
  }
}
