import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { AppConfig } from "./types.ts";

export function getConfigDir(): string {
  const xdg = process.env.XDG_CONFIG_HOME;
  return xdg
    ? join(xdg, "mendot-ringcutie")
    : join(homedir(), ".config", "mendot-ringcutie");
}

export function getConfigPath(): string {
  return join(getConfigDir(), "config.json");
}

export function getCacheDir(): string {
  const xdg = process.env.XDG_CACHE_HOME;
  return xdg
    ? join(xdg, "mendot-ringcutie")
    : join(homedir(), ".cache", "mendot-ringcutie");
}

export async function loadConfig(): Promise<AppConfig> {
  const path = getConfigPath();
  let fileConfig: AppConfig = {};

  try {
    const raw = await readFile(path, "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      fileConfig = parsed as AppConfig;
    }
  } catch {
    // Config file is optional.
  }

  return {
    ...fileConfig,
    geminiApiKey: process.env.GEMINI_API_KEY || fileConfig.geminiApiKey,
    geminiModel: process.env.GEMINI_MODEL || fileConfig.geminiModel || "gemini-2.5-flash",
  };
}

export async function saveConfig(config: AppConfig): Promise<void> {
  const dir = getConfigDir();
  const path = getConfigPath();
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(path, JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
  await chmod(path, 0o600);
}
