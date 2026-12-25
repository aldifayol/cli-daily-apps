import type { ClipCandidate } from "../types.ts";

/**
 * Validates, clamps, and deduplicates clip candidates so every returned clip
 * satisfies: 0 <= start < end <= trackDuration and (end - start) <= maxDuration.
 */
export function normalizeCandidates(
  raw: unknown,
  trackDuration: number,
  maxDuration: number,
  clipCount: number
): ClipCandidate[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  const safeMax = Math.max(1, Math.min(maxDuration, trackDuration));
  const accepted: ClipCandidate[] = [];

  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;

    const rawStart = Number(obj.start);
    const rawEnd = Number(obj.end);
    if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd)) continue;

    let start = Math.max(0, Math.min(rawStart, trackDuration - 1));
    let end = Math.min(trackDuration, rawEnd);

    if (end <= start) {
      end = Math.min(trackDuration, start + safeMax);
    }

    if (end - start > safeMax) {
      end = start + safeMax;
    }

    // Ensure at least 3 seconds if track allows it.
    if (end - start < Math.min(3, trackDuration)) {
      end = Math.min(trackDuration, start + Math.min(safeMax, trackDuration));
      if (end - start < Math.min(3, trackDuration)) {
        start = Math.max(0, end - Math.min(safeMax, trackDuration));
      }
    }

    // Round to 0.1s precision for cleaner display & ffmpeg args.
    start = Math.round(start * 10) / 10;
    end = Math.round(end * 10) / 10;
    if (end - start > safeMax) {
      end = Math.round((start + safeMax) * 10) / 10;
    }

    // Deduplicate overlapping windows whose start differs by < 4s.
    const isDuplicate = accepted.some((prev) => Math.abs(prev.start - start) < 4);
    if (isDuplicate) continue;

    const label =
      typeof obj.label === "string" && obj.label.trim().length > 0
        ? obj.label.trim().slice(0, 60)
        : `Clip ${accepted.length + 1}`;
    const reason =
      typeof obj.reason === "string" && obj.reason.trim().length > 0
        ? obj.reason.trim().slice(0, 140)
        : "Selected highlight";
    const score = typeof obj.score === "number" && Number.isFinite(obj.score) ? obj.score : undefined;

    accepted.push({ start, end, label, reason, score });
    if (accepted.length >= clipCount) break;
  }

  return accepted;
}
