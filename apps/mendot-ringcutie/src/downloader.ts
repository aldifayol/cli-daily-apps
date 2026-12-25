import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { basename, extname, join, resolve } from "node:path";
import { getCacheDir } from "./config.ts";
import type { DownloadedTrack } from "./types.ts";

interface CachedMeta {
  id: string;
  title: string;
  fileName: string;
  duration: number;
}

export function sanitizeUrl(raw: string): string {
  // Handle URLs pasted with shell-escaped characters inside quotes (e.g. \?, \=, \&).
  return raw.trim().replace(/\\([?=&])/g, "$1");
}

function detectJsRuntimeArgs(): string[] {
  // Pass all detected runtimes without breaking early so yt-dlp can fall back
  // (e.g. if an older Deno binary is installed and skipped by yt-dlp).
  const candidates: Array<{ name: string; bin: string }> = [
    { name: "node", bin: "node" },
    { name: "deno", bin: "deno" },
    { name: "bun", bin: "bun" },
    { name: "quickjs", bin: "qjs" },
  ];

  const args: string[] = [];
  for (const candidate of candidates) {
    const resolved = Bun.which(candidate.bin);
    if (resolved) {
      args.push("--js-runtimes", `${candidate.name}:${resolved}`);
    }
  }
  return args;
}

export function isUrl(input: string): boolean {
  return /^https?:\/\//i.test(sanitizeUrl(input));
}

export async function probeDuration(filePath: string): Promise<number> {
  const proc = Bun.spawn(
    [
      "ffprobe",
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "default=noprint_wrappers=1:nokey=1",
      filePath,
    ],
    { stdout: "pipe", stderr: "pipe" }
  );

  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);

  if (exitCode !== 0) {
    throw new Error(`ffprobe gagal membaca durasi: ${stderr.trim() || filePath}`);
  }

  const parsed = Number.parseFloat(stdout.trim());
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Durasi audio tidak valid untuk: ${filePath}`);
  }
  return parsed;
}

function hashUrl(url: string): string {
  return createHash("sha256").update(url.trim()).digest("hex").slice(0, 12);
}

export async function acquireTrack(
  input: string,
  options: { noCache: boolean }
): Promise<DownloadedTrack> {
  const trimmed = sanitizeUrl(input);

  if (!isUrl(trimmed)) {
    const absPath = resolve(trimmed);
    if (!existsSync(absPath)) {
      throw new Error(`File audio lokal tidak ditemukan: ${absPath}`);
    }
    const duration = await probeDuration(absPath);
    const title = basename(absPath, extname(absPath));
    return {
      id: `local-${hashUrl(absPath)}`,
      title,
      sourcePath: absPath,
      duration,
      isLocal: true,
    };
  }

  const cacheRoot = join(getCacheDir(), "tracks");
  await mkdir(cacheRoot, { recursive: true });

  const key = hashUrl(trimmed);
  const trackDir = join(cacheRoot, key);
  const metaPath = join(trackDir, "meta.json");

  if (!options.noCache && existsSync(metaPath)) {
    try {
      const meta = JSON.parse(await readFile(metaPath, "utf8")) as CachedMeta;
      const sourcePath = join(trackDir, meta.fileName);
      if (existsSync(sourcePath)) {
        return {
          id: meta.id,
          title: meta.title,
          sourcePath,
          duration: meta.duration,
          isLocal: false,
        };
      }
    } catch {
      // Cache corrupt — fall through and re-download.
    }
  }

  await mkdir(trackDir, { recursive: true });

  const jsRuntimeArgs = detectJsRuntimeArgs();
  const outputTemplate = join(trackDir, "audio.%(ext)s");
  const proc = Bun.spawn(
    [
      "yt-dlp",
      "--no-playlist",
      ...jsRuntimeArgs,
      "-f",
      "bestaudio/best",
      "--print",
      "after_move:filepath",
      "--print",
      "%(id)s\t%(title)s",
      "-o",
      outputTemplate,
      trimmed,
    ],
    { stdout: "pipe", stderr: "pipe" }
  );

  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);

  if (exitCode !== 0) {
    throw new Error(`yt-dlp gagal mengunduh audio:\n${stderr.trim()}`);
  }

  const lines = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  let id = key;
  let title = key;
  for (const line of lines) {
    if (line.includes("\t")) {
      const [rawId, rawTitle] = line.split("\t", 2);
      if (rawId) id = rawId.trim();
      if (rawTitle) title = rawTitle.trim();
    }
  }

  const files = await readdir(trackDir);
  const audioFile = files.find((f) => f.startsWith("audio.") && !f.endsWith(".part"));
  if (!audioFile) {
    throw new Error(`File audio hasil download tidak ditemukan di: ${trackDir}`);
  }

  const sourcePath = join(trackDir, audioFile);
  const duration = await probeDuration(sourcePath);

  const meta: CachedMeta = {
    id,
    title,
    fileName: audioFile,
    duration,
  };
  await writeFile(metaPath, JSON.stringify(meta, null, 2) + "\n", "utf8");

  return {
    id,
    title,
    sourcePath,
    duration,
    isLocal: false,
  };
}
