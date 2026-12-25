export interface PlayerBinary {
  name: "afplay" | "ffplay";
  path: string;
}

export interface PreflightResult {
  ffmpeg: string;
  ffprobe: string;
  ytDlp: string | null;
  player: PlayerBinary | null;
}

function installHint(tool: "ffmpeg" | "yt-dlp"): string {
  if (process.platform === "darwin") {
    return `brew install ${tool}`;
  }
  if (process.platform === "win32") {
    return tool === "ffmpeg"
      ? "winget install Gyan.FFmpeg"
      : "winget install yt-dlp.yt-dlp";
  }
  return tool === "ffmpeg"
    ? "sudo apt install ffmpeg   # atau brew install ffmpeg"
    : "pipx install yt-dlp   # atau brew install yt-dlp";
}

export function detectPlayer(): PlayerBinary | null {
  if (process.platform === "darwin") {
    const afplay = Bun.which("afplay");
    if (afplay) return { name: "afplay", path: afplay };
  }
  const ffplay = Bun.which("ffplay");
  if (ffplay) return { name: "ffplay", path: ffplay };
  return null;
}

export function runPreflight(options: {
  requireYtDlp: boolean;
  requirePlayer: boolean;
}): PreflightResult {
  const ffmpeg = Bun.which("ffmpeg");
  const ffprobe = Bun.which("ffprobe");
  const ytDlp = Bun.which("yt-dlp");
  const player = detectPlayer();

  const missing: string[] = [];

  if (!ffmpeg || !ffprobe) {
    missing.push(`- ffmpeg/ffprobe belum terpasang. Install: ${installHint("ffmpeg")}`);
  }
  if (options.requireYtDlp && !ytDlp) {
    missing.push(`- yt-dlp belum terpasang. Install: ${installHint("yt-dlp")}`);
  }
  if (options.requirePlayer && !player) {
    missing.push(
      `- Audio player (afplay/ffplay) tidak ditemukan. Install: ${installHint("ffmpeg")} (atau jalankan dengan --no-play)`
    );
  }

  if (missing.length > 0) {
    throw new Error(
      `Dependency sistem kurang:\n${missing.join("\n")}\n\nSetelah install, jalankan ulang perintah ini.`
    );
  }

  return {
    ffmpeg: ffmpeg!,
    ffprobe: ffprobe!,
    ytDlp,
    player,
  };
}
