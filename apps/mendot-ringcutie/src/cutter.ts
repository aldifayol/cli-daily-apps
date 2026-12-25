import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { ClipCandidate, DownloadedTrack, OutputFormat, RenderedClip } from "./types.ts";
import { sanitizeFilename } from "./types.ts";

export interface CutOptions {
  outputDir: string;
  format: OutputFormat;
  maxDuration: number;
  fadeIn: number;
  fadeOut: number;
  loudnorm: boolean;
}

export async function cutClip(
  track: DownloadedTrack,
  candidate: ClipCandidate,
  index: number,
  options: CutOptions
): Promise<RenderedClip> {
  await mkdir(options.outputDir, { recursive: true });

  const start = Math.max(0, Math.min(candidate.start, track.duration - 1));
  const rawEnd = Math.min(track.duration, candidate.end);
  const duration = Math.max(1, Math.min(options.maxDuration, rawEnd - start));
  const end = start + duration;

  const baseName = `${sanitizeFilename(track.title)}-clip-${index + 1}`;
  const filePath = join(options.outputDir, `${baseName}.${options.format}`);

  const filters: string[] = [];
  if (options.loudnorm) {
    filters.push("loudnorm=I=-14:TP=-1.5:LRA=11");
  }
  if (options.fadeIn > 0) {
    const fi = Math.min(options.fadeIn, duration / 3);
    filters.push(`afade=t=in:st=0:d=${fi.toFixed(2)}`);
  }
  if (options.fadeOut > 0) {
    const fo = Math.min(options.fadeOut, duration / 2);
    const fadeStart = Math.max(0, duration - fo);
    filters.push(`afade=t=out:st=${fadeStart.toFixed(2)}:d=${fo.toFixed(2)}`);
  }

  const codecArgs: string[] =
    options.format === "mp3"
      ? ["-c:a", "libmp3lame", "-b:a", "192k", "-f", "mp3"]
      : options.format === "m4r"
        ? ["-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-f", "ipod"]
        : ["-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-f", "mp4"];

  const args: string[] = [
    "ffmpeg",
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-ss",
    start.toFixed(2),
    "-t",
    duration.toFixed(2),
    "-i",
    track.sourcePath,
    "-vn",
  ];

  if (filters.length > 0) {
    args.push("-af", filters.join(","));
  }

  args.push(...codecArgs, filePath);

  const proc = Bun.spawn(args, { stdout: "pipe", stderr: "pipe" });
  const [, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);

  if (exitCode !== 0) {
    throw new Error(`ffmpeg gagal memotong klip #${index + 1}: ${stderr.trim()}`);
  }

  return {
    ...candidate,
    start: Math.round(start * 10) / 10,
    end: Math.round(end * 10) / 10,
    duration: Math.round(duration * 10) / 10,
    index,
    filePath,
  };
}
