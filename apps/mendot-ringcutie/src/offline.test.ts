import { describe, expect, test } from "bun:test";
import { normalizeCandidates } from "./analyzer/index.ts";
import {
  bucketPerSecond,
  parseEbur128Log,
  selectHighEnergyWindows,
} from "./analyzer/offline.ts";
import { formatTimestamp, sanitizeFilename } from "./types.ts";

describe("parseEbur128Log", () => {
  test("parses momentary LUFS points and clamps silence", () => {
    const sample = [
      "[Parsed_ebur128_0 @ 0x1] t: 0.100   TARGET:-23 LUFS    M:-120.7 S:-120.7",
      "[Parsed_ebur128_0 @ 0x1] t: 0.500   TARGET:-23 LUFS    M: -14.2 S: -18.5",
      "[Parsed_ebur128_0 @ 0x1] t: 1.200   TARGET:-23 LUFS    M:  -9.8 S: -11.0",
    ].join("\n");

    const points = parseEbur128Log(sample);
    expect(points).toHaveLength(3);
    expect(points[0]).toEqual({ time: 0.1, momentaryLufs: -60 });
    expect(points[1]).toEqual({ time: 0.5, momentaryLufs: -14.2 });
    expect(points[2]).toEqual({ time: 1.2, momentaryLufs: -9.8 });
  });
});

describe("bucketPerSecond & selectHighEnergyWindows", () => {
  test("picks separated loud segments and ignores quiet intro", () => {
    const energy = Array.from({ length: 120 }, (_, sec) => {
      if (sec < 10) return -32; // quiet intro
      if (sec >= 30 && sec < 55) return -8; // loud chorus 1
      if (sec >= 80 && sec < 108) return -7; // loud chorus 2
      return -20; // verse
    });

    const clips = selectHighEnergyWindows(energy, 20, 2);
    expect(clips).toHaveLength(2);
    // Loudest chorus 2 should be chosen, and chorus 1 should be the other.
    const starts = clips.map((c) => c.start).sort((a, b) => a - b);
    expect(starts[0]).toBeGreaterThanOrEqual(25);
    expect(starts[0]).toBeLessThanOrEqual(40);
    expect(starts[1]).toBeGreaterThanOrEqual(75);
    expect(starts[1]).toBeLessThanOrEqual(90);
    expect(Math.abs(starts[1] - starts[0])).toBeGreaterThanOrEqual(12);
  });

  test("buckets fractional points into per-second averages", () => {
    const buckets = bucketPerSecond(
      [
        { time: 0.2, momentaryLufs: -20 },
        { time: 0.8, momentaryLufs: -10 },
        { time: 1.5, momentaryLufs: -8 },
      ],
      3
    );
    expect(buckets).toHaveLength(3);
    expect(buckets[0]).toBeCloseTo(-15, 5);
    expect(buckets[1]).toBeCloseTo(-8, 5);
    expect(buckets[2]).toBeCloseTo(-8, 5);
  });
});

describe("normalizeCandidates", () => {
  test("clamps duration, bounds, and deduplicates overlapping starts", () => {
    const result = normalizeCandidates(
      [
        { start: -5, end: 50, label: "Too Wide" },
        { start: 1.5, end: 30, label: "Duplicate" },
        { start: 60, end: 110, label: "Second" },
        { start: 195, end: 250, label: "Near End" },
      ],
      200,
      29.8,
      4
    );

    expect(result.length).toBe(3);
    expect(result[0].start).toBe(0);
    expect(result[0].end - result[0].start).toBeLessThanOrEqual(29.8);
    expect(result[1].start).toBe(60);
    expect(result[1].end).toBeCloseTo(89.8, 1);
    expect(result[2].end).toBeLessThanOrEqual(200);
  });
});

describe("helpers", () => {
  test("formatTimestamp formats mm:ss.t", () => {
    expect(formatTimestamp(65.4)).toBe("01:05.4");
    expect(formatTimestamp(0)).toBe("00:00.0");
  });

  test("sanitizeFilename removes unsafe characters", () => {
    expect(sanitizeFilename("Lagu Keren (Official Video) #1!")).toBe(
      "lagu-keren-official-video-1"
    );
  });
});
