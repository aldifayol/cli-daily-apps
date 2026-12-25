import type { AudioAnalyzer, ClipCandidate, DownloadedTrack } from "../types.ts";
import { normalizeCandidates } from "./index.ts";

export interface LoudnessPoint {
  time: number;
  momentaryLufs: number;
}

/**
 * Parses ffmpeg `ebur128=framelog=info` output into timestamped momentary LUFS values.
 * Example line:
 *   [Parsed_ebur128_0 @ 0x...] t: 1.29998   TARGET:-23 LUFS    M: -20.5 S: -22.1 ...
 */
export function parseEbur128Log(output: string): LoudnessPoint[] {
  const points: LoudnessPoint[] = [];
  const lineRegex = /\bt:\s*(\d+(?:\.\d+)?)\b.*?\bM:\s*(-?\d+(?:\.\d+)?)/;

  for (const line of output.split(/\r?\n/)) {
    const match = line.match(lineRegex);
    if (!match) continue;
    const time = Number.parseFloat(match[1]);
    const momentaryLufs = Number.parseFloat(match[2]);
    if (!Number.isFinite(time) || !Number.isFinite(momentaryLufs)) continue;
    // Clamp digital silence (-120.7 / -inf) so averages don't explode.
    points.push({ time, momentaryLufs: Math.max(-60, momentaryLufs) });
  }

  return points;
}

/**
 * Aggregates high-frequency LUFS points into 1-second buckets.
 */
export function bucketPerSecond(points: LoudnessPoint[], totalDuration: number): number[] {
  const seconds = Math.max(1, Math.ceil(totalDuration));
  const sums = new Float64Array(seconds);
  const counts = new Uint32Array(seconds);

  for (const pt of points) {
    const idx = Math.floor(pt.time);
    if (idx < 0 || idx >= seconds) continue;
    sums[idx] += pt.momentaryLufs;
    counts[idx] += 1;
  }

  const buckets: number[] = [];
  let lastValid = -35;
  for (let i = 0; i < seconds; i++) {
    if (counts[i] > 0) {
      lastValid = sums[i] / counts[i];
    }
    buckets.push(lastValid);
  }
  return buckets;
}

/**
 * Selects top non-overlapping energy windows with an onset/drop bonus so
 * transitions from quiet verse -> loud chorus score higher.
 */
export function selectHighEnergyWindows(
  perSecondLufs: number[],
  windowSize: number,
  clipCount: number
): ClipCandidate[] {
  const total = perSecondLufs.length;
  const effectiveWindow = Math.max(1, Math.min(Math.floor(windowSize), total));

  if (total <= effectiveWindow) {
    return [
      {
        start: 0,
        end: total,
        label: "Full Track",
        reason: "Durasi lagu lebih pendek dari batas klip maksimum",
        score: 1,
      },
    ];
  }

  interface ScoredWindow {
    start: number;
    end: number;
    score: number;
    avgLufs: number;
    onsetJump: number;
  }

  const candidates: ScoredWindow[] = [];

  for (let start = 0; start <= total - effectiveWindow; start++) {
    let sum = 0;
    for (let i = start; i < start + effectiveWindow; i++) {
      sum += perSecondLufs[i];
    }
    const avgLufs = sum / effectiveWindow;

    // Look 4 seconds before vs first 4 seconds inside window to reward chorus drops.
    const lookbackStart = Math.max(0, start - 4);
    let beforeSum = 0;
    let beforeCount = 0;
    for (let i = lookbackStart; i < start; i++) {
      beforeSum += perSecondLufs[i];
      beforeCount++;
    }
    const beforeAvg = beforeCount > 0 ? beforeSum / beforeCount : avgLufs;

    const entryEnd = Math.min(total, start + 4);
    let entrySum = 0;
    for (let i = start; i < entryEnd; i++) {
      entrySum += perSecondLufs[i];
    }
    const entryAvg = entrySum / Math.max(1, entryEnd - start);
    const onsetJump = Math.max(0, entryAvg - beforeAvg);

    // Slight penalty for the very first 5 seconds to avoid quiet intros/logos.
    const introPenalty = start < 5 ? 1.5 : 0;

    const score = avgLufs + onsetJump * 0.35 - introPenalty;
    candidates.push({
      start,
      end: start + effectiveWindow,
      score,
      avgLufs,
      onsetJump,
    });
  }

  candidates.sort((a, b) => b.score - a.score);

  const minGap = Math.max(12, Math.floor(effectiveWindow * 0.6));
  const selected: ClipCandidate[] = [];

  for (const cand of candidates) {
    const overlaps = selected.some((prev) => Math.abs(prev.start - cand.start) < minGap);
    if (overlaps) continue;

    const rank = selected.length + 1;
    const dropTag = cand.onsetJump >= 3 ? " + beat/energy drop" : "";
    selected.push({
      start: cand.start,
      end: cand.end,
      label: `Peak Energi #${rank}`,
      reason: `Rata-rata ${cand.avgLufs.toFixed(1)} LUFS${dropTag} (analisis ebur128 lokal)`,
      score: Number(cand.score.toFixed(2)),
    });

    if (selected.length >= clipCount) break;
  }

  return selected;
}

export class OfflineLoudnessAnalyzer implements AudioAnalyzer {
  readonly name = "offline" as const;

  async analyze(
    track: DownloadedTrack,
    options: { maxDuration: number; clipCount: number }
  ): Promise<ClipCandidate[]> {
    const proc = Bun.spawn(
      [
        "ffmpeg",
        "-hide_banner",
        "-nostats",
        "-i",
        track.sourcePath,
        "-af",
        "ebur128=framelog=info",
        "-f",
        "null",
        "-",
      ],
      { stdout: "pipe", stderr: "pipe" }
    );

    const [, stderr, exitCode] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);

    if (exitCode !== 0) {
      throw new Error(`ffmpeg ebur128 gagal menganalisis audio:\n${stderr.trim()}`);
    }

    const points = parseEbur128Log(stderr);
    if (points.length === 0) {
      // Safe fallback: pick evenly spaced segments.
      const fallback: ClipCandidate[] = [];
      const len = Math.min(options.maxDuration, track.duration);
      const step = Math.max(len, track.duration / (options.clipCount + 1));
      for (let i = 0; i < options.clipCount; i++) {
        const start = Math.min(Math.max(0, track.duration - len), i * step);
        fallback.push({
          start,
          end: start + len,
          label: `Segmen #${i + 1}`,
          reason: "Fallback merata (log ebur128 kosong)",
        });
      }
      return normalizeCandidates(fallback, track.duration, options.maxDuration, options.clipCount);
    }

    const perSecond = bucketPerSecond(points, track.duration);
    const windowSize = Math.min(options.maxDuration, track.duration);
    const selected = selectHighEnergyWindows(perSecond, windowSize, options.clipCount);
    return normalizeCandidates(selected, track.duration, options.maxDuration, options.clipCount);
  }
}
