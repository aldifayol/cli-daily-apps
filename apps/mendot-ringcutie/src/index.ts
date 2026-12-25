#!/usr/bin/env bun
import { resolve } from "node:path";
import { GeminiAudioAnalyzer } from "./analyzer/gemini.ts";
import { OfflineLoudnessAnalyzer } from "./analyzer/offline.ts";
import { loadConfig } from "./config.ts";
import { cutClip, type CutOptions } from "./cutter.ts";
import { acquireTrack, isUrl } from "./downloader.ts";
import { runInteractivePlayer } from "./player.ts";
import { runPreflight } from "./preflight.ts";
import type {
  AnalyzerProvider,
  AudioAnalyzer,
  CliOptions,
  OutputFormat,
  RenderedClip,
} from "./types.ts";
import { formatTimestamp } from "./types.ts";

function printHelp(): void {
  console.log(`mendot-ringcutie — CLI pemotong lagu/ringtone berbasis AI & offline loudness

Pemakaian:
  mendot-ringcutie [opsi] <url-atau-path-audio>

Opsi:
  --offline                    Analisis loudness lokal via ffmpeg ebur128 (tanpa API key)
  --provider <gemini|offline>  Pilih analyzer (default: gemini)
  --model <id>                 Model Gemini (default: gemini-2.5-flash)
  --format <m4a|m4r|mp3>       Format output (default: m4a)
  --max-duration <detik>       Maks durasi klip (default: 29.8)
  --clips <jumlah>             Jumlah kandidat klip 1-9 (default: 4)
  --fade-in <detik>            Durasi fade-in (default: 0.3)
  --fade-out <detik>           Durasi fade-out (default: 0.8)
  --no-loudnorm                Matikan normalisasi loudnorm (-14 LUFS)
  --output-dir <path>          Folder hasil potongan (default: ./clips)
  --no-cache                   Paksa download ulang audio dari URL
  --no-play                    Hanya potong file tanpa membuka interactive player
  -h, --help                   Tampilkan bantuan ini

Environment variable:
  GEMINI_API_KEY               API key untuk Gemini Native Audio
  GEMINI_MODEL                 Override model Gemini default
`);
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    input: "",
    offline: false,
    provider: "gemini",
    model: "gemini-2.5-flash",
    format: "m4a",
    maxDuration: 29.8,
    clips: 4,
    fadeIn: 0.3,
    fadeOut: 0.8,
    loudnorm: true,
    outputDir: resolve(process.cwd(), "clips"),
    noCache: false,
    noPlay: false,
    help: false,
  };

  let explicitProvider: AnalyzerProvider | null = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      options.help = true;
      return options;
    }
    if (arg === "--offline") {
      options.offline = true;
      continue;
    }
    if (arg === "--no-loudnorm") {
      options.loudnorm = false;
      continue;
    }
    if (arg === "--no-cache") {
      options.noCache = true;
      continue;
    }
    if (arg === "--no-play") {
      options.noPlay = true;
      continue;
    }

    const next = (): string => {
      const value = argv[i + 1];
      if (!value) {
        throw new Error(`Opsi ${arg} membutuhkan nilai.`);
      }
      i++;
      return value;
    };

    if (arg === "--provider") {
      const val = next();
      if (val !== "gemini" && val !== "offline") {
        throw new Error(`Provider tidak valid: ${val} (gunakan gemini atau offline)`);
      }
      explicitProvider = val;
      continue;
    }
    if (arg === "--model") {
      options.model = next();
      continue;
    }
    if (arg === "--format") {
      const val = next() as OutputFormat;
      if (val !== "m4a" && val !== "m4r" && val !== "mp3") {
        throw new Error(`Format tidak valid: ${val} (gunakan m4a, m4r, atau mp3)`);
      }
      options.format = val;
      continue;
    }
    if (arg === "--max-duration") {
      const val = Number.parseFloat(next());
      if (!Number.isFinite(val) || val < 3 || val > 180) {
        throw new Error("--max-duration harus antara 3 dan 180 detik.");
      }
      options.maxDuration = val;
      continue;
    }
    if (arg === "--clips") {
      const val = Number.parseInt(next(), 10);
      if (!Number.isFinite(val) || val < 1 || val > 9) {
        throw new Error("--clips harus antara 1 dan 9.");
      }
      options.clips = val;
      continue;
    }
    if (arg === "--fade-in") {
      options.fadeIn = Math.max(0, Number.parseFloat(next()));
      continue;
    }
    if (arg === "--fade-out") {
      options.fadeOut = Math.max(0, Number.parseFloat(next()));
      continue;
    }
    if (arg === "--output-dir") {
      options.outputDir = resolve(next());
      continue;
    }
    if (arg.startsWith("-")) {
      throw new Error(`Opsi tidak dikenal: ${arg}`);
    }
    if (!options.input) {
      options.input = arg;
    } else {
      throw new Error(`Argumen berlebih: ${arg}`);
    }
  }

  options.provider = options.offline ? "offline" : explicitProvider ?? "gemini";
  return options;
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  if (options.help || !options.input) {
    printHelp();
    process.exit(options.help ? 0 : 1);
  }

  const config = await loadConfig();
  const model = options.model || config.geminiModel || "gemini-2.5-flash";

  const preflight = runPreflight({
    requireYtDlp: isUrl(options.input),
    requirePlayer: !options.noPlay && Boolean(process.stdin.isTTY),
  });

  console.log(`→ Mengambil audio: ${options.input}`);
  const track = await acquireTrack(options.input, { noCache: options.noCache });
  console.log(`✓ Audio siap: ${track.title} (${formatTimestamp(track.duration)})`);

  let analyzer: AudioAnalyzer;
  if (options.provider === "offline") {
    analyzer = new OfflineLoudnessAnalyzer();
  } else {
    if (!config.geminiApiKey) {
      throw new Error(
        `GEMINI_API_KEY belum diset.\n` +
          `Set via environment variable:\n` +
          `  export GEMINI_API_KEY="your-key"\n` +
          `Atau jalankan mode lokal tanpa AI:\n` +
          `  mendot-ringcutie --offline "${options.input}"`
      );
    }
    analyzer = new GeminiAudioAnalyzer(config.geminiApiKey, model);
  }

  console.log(`→ Menganalisis kandidat potongan (${analyzer.name})...`);
  const candidates = await analyzer.analyze(track, {
    maxDuration: options.maxDuration,
    clipCount: options.clips,
  });

  const cutOptions: CutOptions = {
    outputDir: options.outputDir,
    format: options.format,
    maxDuration: options.maxDuration,
    fadeIn: options.fadeIn,
    fadeOut: options.fadeOut,
    loudnorm: options.loudnorm,
  };

  console.log(
    `→ Memotong ${candidates.length} klip (.${cutOptions.format}, loudnorm=${cutOptions.loudnorm ? "ON" : "OFF"})...`
  );
  const rendered: RenderedClip[] = [];
  for (let i = 0; i < candidates.length; i++) {
    const clip = await cutClip(track, candidates[i], i, cutOptions);
    rendered.push(clip);
    console.log(
      `  [${i + 1}] ${clip.label}: ${formatTimestamp(clip.start)} → ${formatTimestamp(clip.end)} (${clip.duration.toFixed(1)}s) -> ${clip.filePath}`
    );
  }

  if (options.noPlay || !preflight.player || !process.stdin.isTTY) {
    console.log("\nSelesai. File klip tersimpan di:", cutOptions.outputDir);
    return;
  }

  await runInteractivePlayer({
    track,
    clips: rendered,
    player: preflight.player,
    cutOptions,
  });
}

main().catch((err) => {
  console.error(`\n✖ Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
