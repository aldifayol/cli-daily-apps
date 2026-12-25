import { readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AudioAnalyzer, ClipCandidate, DownloadedTrack } from "../types.ts";
import { normalizeCandidates } from "./index.ts";

/**
 * Transcodes the source audio into a lightweight mono 32 kbps MP3 strictly for
 * AI analysis. The final ringtone cut still reads from the original cached file.
 */
async function createLightweightAnalysisAudio(sourcePath: string): Promise<string> {
  const tmpFile = join(tmpdir(), `mendot-ringcutie-${Date.now()}-${Math.random().toString(36).slice(2)}.mp3`);

  const proc = Bun.spawn(
    [
      "ffmpeg",
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-i",
      sourcePath,
      "-vn",
      "-ac",
      "1",
      "-ar",
      "16000",
      "-b:a",
      "32k",
      tmpFile,
    ],
    { stdout: "pipe", stderr: "pipe" }
  );

  const [, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);

  if (exitCode !== 0) {
    throw new Error(`Gagal kompresi audio sementara untuk AI: ${stderr.trim()}`);
  }

  return tmpFile;
}

export class GeminiAudioAnalyzer implements AudioAnalyzer {
  readonly name = "gemini" as const;

  constructor(
    private readonly apiKey: string,
    private readonly model: string = "gemini-2.5-flash"
  ) {}

  async analyze(
    track: DownloadedTrack,
    options: { maxDuration: number; clipCount: number }
  ): Promise<ClipCandidate[]> {
    const tmpAudioPath = await createLightweightAnalysisAudio(track.sourcePath);

    try {
      const audioBytes = await readFile(tmpAudioPath);
      const base64Audio = audioBytes.toString("base64");

      const prompt = [
        `Analisis file audio lagu "${track.title}" (durasi total ${track.duration.toFixed(1)} detik).`,
        `Pilih tepat ${options.clipCount} bagian paling catchy/ikonik yang cocok dijadikan ringtone HP (misalnya chorus/reff, hook vokal, atau beat drop).`,
        `Aturan ketat:`,
        `- Setiap klip WAJIB berdurasi antara 15 sampai ${options.maxDuration} detik (end - start <= ${options.maxDuration}).`,
        `- 0 <= start < end <= ${track.duration.toFixed(1)}.`,
        `- Utamakan mulai tepat di awal kalimat vokal atau ketukan bar, hindari intro/outro sepi.`,
        `- Antar klip sebaiknya berasal dari bagian lagu yang berbeda.`,
        `Balas HANYA dalam JSON array dengan format:`,
        `[{"start": 62.5, "end": 90.0, "label": "Chorus #1", "reason": "alasan singkat"}]`,
      ].join("\n");

      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent?key=${encodeURIComponent(this.apiKey)}`;

      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                {
                  inline_data: {
                    mime_type: "audio/mp3",
                    data: base64Audio,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.2,
          },
        }),
      });

      if (!response.ok) {
        const errBody = await response.text();
        throw new Error(`Gemini API error (${response.status}): ${errBody.slice(0, 400)}`);
      }

      const data = (await response.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };

      const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
      if (!rawText.trim()) {
        throw new Error("Gemini tidak mengembalikan teks JSON.");
      }

      const parsed: unknown = JSON.parse(rawText);
      const normalized = normalizeCandidates(
        parsed,
        track.duration,
        options.maxDuration,
        options.clipCount
      );

      if (normalized.length === 0) {
        throw new Error("Respons Gemini tidak berisi kandidat timestamp yang valid.");
      }

      return normalized;
    } finally {
      await rm(tmpAudioPath, { force: true }).catch(() => {});
    }
  }
}
