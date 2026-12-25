export type OutputFormat = "m4a" | "m4r" | "mp3";
export type AnalyzerProvider = "gemini" | "offline";

export interface ClipCandidate {
  start: number;
  end: number;
  label: string;
  reason: string;
  score?: number;
}

export interface RenderedClip extends ClipCandidate {
  index: number;
  filePath: string;
  duration: number;
}

export interface DownloadedTrack {
  id: string;
  title: string;
  sourcePath: string;
  duration: number;
  isLocal: boolean;
}

export interface AppConfig {
  geminiApiKey?: string;
  geminiModel?: string;
  defaultProvider?: AnalyzerProvider;
  defaultFormat?: OutputFormat;
  defaultMaxDuration?: number;
}

export interface CliOptions {
  input: string;
  offline: boolean;
  provider: AnalyzerProvider;
  model: string;
  format: OutputFormat;
  maxDuration: number;
  clips: number;
  fadeIn: number;
  fadeOut: number;
  loudnorm: boolean;
  outputDir: string;
  noCache: boolean;
  noPlay: boolean;
  help: boolean;
}

export interface AudioAnalyzer {
  readonly name: AnalyzerProvider;
  analyze(
    track: DownloadedTrack,
    options: { maxDuration: number; clipCount: number }
  ): Promise<ClipCandidate[]>;
}

export function formatTimestamp(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe - Math.floor(safe)) * 10);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths}`;
}

export function sanitizeFilename(name: string): string {
  const cleaned = name
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/[\s_-]+/g, "-")
    .toLowerCase();
  return (cleaned || "ringtone").slice(0, 60);
}
