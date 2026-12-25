import { type Subprocess } from "bun";
import { cutClip, type CutOptions } from "./cutter.ts";
import type { PlayerBinary } from "./preflight.ts";
import type { DownloadedTrack, RenderedClip } from "./types.ts";
import { formatTimestamp } from "./types.ts";

const NUDGE_STEP = 0.5;

export async function runInteractivePlayer(params: {
  track: DownloadedTrack;
  clips: RenderedClip[];
  player: PlayerBinary;
  cutOptions: CutOptions;
}): Promise<void> {
  const { track, clips, player, cutOptions } = params;

  if (!process.stdin.isTTY) {
    console.log("\n(Terminal non-interaktif: melewati interactive player.)");
    return;
  }

  let activeProc: Subprocess | null = null;
  let playingIndex: number | null = null;
  let selectedIndex = 0;
  let isBusy = false;
  let statusMessage = "Pilih nomor klip (1-" + clips.length + ") untuk mulai memutar.";

  const stopPlayback = (): void => {
    if (activeProc) {
      try {
        activeProc.kill();
      } catch {
        // Process already exited.
      }
      activeProc = null;
    }
    playingIndex = null;
  };

  const restoreTerminal = (): void => {
    stopPlayback();
    try {
      if (process.stdin.isTTY && process.stdin.isRaw) {
        process.stdin.setRawMode(false);
      }
      process.stdin.pause();
    } catch {
      // Ignore cleanup errors on exit.
    }
  };

  const render = (): void => {
    console.clear();
    console.log(`mendot-ringcutie — ${track.title}`);
    console.log(
      `Total: ${formatTimestamp(track.duration)} | Format: .${cutOptions.format} | Loudnorm: ${cutOptions.loudnorm ? "ON (-14 LUFS)" : "OFF"}`
    );
    console.log("─".repeat(64));

    clips.forEach((clip, idx) => {
      const marker =
        playingIndex === idx ? "▶" : selectedIndex === idx ? ">" : " ";
      const num = idx + 1;
      console.log(
        ` ${marker} [${num}] ${clip.label}  ${formatTimestamp(clip.start)} → ${formatTimestamp(clip.end)} (${clip.duration.toFixed(1)}s)`
      );
      console.log(`       ${clip.reason}`);
    });

    console.log("─".repeat(64));
    console.log(
      "Kontrol: [1-" +
        clips.length +
        "] Putar  [Space/s/Esc] Stop  [ / ] Geser ±0.5s  [r] Reveal Finder  [q] Keluar"
    );
    console.log(`Status : ${statusMessage}`);
  };

  const startPlayback = (idx: number): void => {
    const clip = clips[idx];
    if (!clip) return;

    stopPlayback();
    selectedIndex = idx;
    playingIndex = idx;
    statusMessage = `Memutar klip #${idx + 1} (${clip.label})...`;

    const args =
      player.name === "afplay"
        ? [player.path, clip.filePath]
        : [player.path, "-nodisp", "-autoexit", "-loglevel", "quiet", clip.filePath];

    const proc = Bun.spawn(args, {
      stdout: "ignore",
      stderr: "ignore",
    });
    activeProc = proc;

    proc.exited.then(() => {
      if (activeProc === proc) {
        activeProc = null;
        playingIndex = null;
        statusMessage = `Selesai memutar klip #${idx + 1}.`;
        render();
      }
    });

    render();
  };

  const nudgeSelected = async (delta: number): Promise<void> => {
    if (isBusy) return;
    const idx = selectedIndex;
    const current = clips[idx];
    if (!current) return;

    isBusy = true;
    const wasPlaying = playingIndex === idx;
    stopPlayback();

    const duration = current.duration;
    const nextStart = Math.max(
      0,
      Math.min(track.duration - duration, current.start + delta)
    );
    const nextEnd = Math.min(track.duration, nextStart + duration);

    statusMessage = `Menggeser klip #${idx + 1} (${delta > 0 ? "+" : ""}${delta.toFixed(1)}s) & memotong ulang...`;
    render();

    try {
      const updated = await cutClip(
        track,
        {
          ...current,
          start: nextStart,
          end: nextEnd,
        },
        idx,
        cutOptions
      );
      clips[idx] = updated;
      statusMessage = `Klip #${idx + 1} digeser ke ${formatTimestamp(updated.start)} → ${formatTimestamp(updated.end)}.`;
      isBusy = false;
      if (wasPlaying) {
        startPlayback(idx);
      } else {
        render();
      }
    } catch (err) {
      isBusy = false;
      statusMessage = `Gagal re-cut: ${err instanceof Error ? err.message : String(err)}`;
      render();
    }
  };

  const revealInFinder = (idx: number): void => {
    const clip = clips[idx];
    if (!clip) return;
    if (process.platform === "darwin") {
      Bun.spawn(["open", "-R", clip.filePath], {
        stdout: "ignore",
        stderr: "ignore",
      });
      statusMessage = `Dibuka di Finder: ${clip.filePath}`;
    } else {
      statusMessage = `Path file: ${clip.filePath}`;
    }
    render();
  };

  await new Promise<void>((resolve) => {
    const finish = (): void => {
      process.stdin.off("data", onData);
      process.off("SIGINT", onSignal);
      process.off("SIGTERM", onSignal);
      process.off("exit", onExit);
      restoreTerminal();
      console.log("\nSelesai. File klip tersimpan di:", cutOptions.outputDir);
      resolve();
    };

    const onExit = (): void => {
      restoreTerminal();
    };

    const onSignal = (): void => {
      finish();
      process.exit(130);
    };

    const onData = (chunk: Buffer): void => {
      const key = chunk.toString("utf8");

      // Ctrl+C
      if (key === "\u0003") {
        finish();
        return;
      }

      if (key === "q" || key === "Q") {
        finish();
        return;
      }

      // Space, s, or bare Escape -> stop playback without quitting.
      if (key === " " || key === "s" || key === "S" || key === "\u001b") {
        stopPlayback();
        statusMessage = "Pemutaran dihentikan.";
        render();
        return;
      }

      if (key === "[") {
        void nudgeSelected(-NUDGE_STEP);
        return;
      }

      if (key === "]") {
        void nudgeSelected(NUDGE_STEP);
        return;
      }

      if (key === "r" || key === "R" || key === "e" || key === "E") {
        revealInFinder(selectedIndex);
        return;
      }

      if (/^[1-9]$/.test(key)) {
        const idx = Number.parseInt(key, 10) - 1;
        if (idx < clips.length) {
          startPlayback(idx);
        }
      }
    };

    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on("data", onData);
    process.on("SIGINT", onSignal);
    process.on("SIGTERM", onSignal);
    process.on("exit", onExit);

    render();
  });
}
