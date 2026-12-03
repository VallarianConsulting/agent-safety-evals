// Reads .env from the current directory without overwriting what is already in the environment. No dependency:
// a portfolio repo should install and run from a clean clone with nothing but Node.
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

export function loadEnv(file = path.resolve(".env")): void {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq < 0) continue;
    const key = t.slice(0, eq).trim();
    if (process.env[key] !== undefined) continue; // the real environment wins over the file
    process.env[key] = t.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
  }
}
