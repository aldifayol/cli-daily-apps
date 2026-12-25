# `mendot-ringcutie-rs` (Rust Edition — Scaffold)

Versi **Rust** berdampingan dengan `apps/mendot-ringcutie/` (TypeScript + Bun) untuk belajar Rust sekaligus menghasilkan binary native yang jauh lebih kecil.

## Status Saat Ini
- **Pipeline `--offline` sudah jalan** (zero external crate dependencies — compile dalam <1 detik):
  - `src/preflight.rs` — cek `ffmpeg`, `ffprobe`, `yt-dlp`, `afplay`/`ffplay`
  - `src/downloader.rs` — `sanitize_url`, auto-detect JS runtime (`node` → `deno` → `bun` → `quickjs`), download `yt-dlp` ke `/tmp` cache
  - `src/analyzer.rs` — parser `ffmpeg ebur128=framelog=info`, sliding window + onset bonus + NMS, `normalize_candidates` + unit tests
  - `src/cutter.rs` — `ffmpeg` cut + `loudnorm=I=-14:TP=-1.5:LRA=11` + fade in/out + clamp `≤29.8s` (`.m4a`/`.m4r`/`.mp3`)
  - `src/main.rs` — CLI parser & orkestrasi pipeline
- **Langkah belajar berikutnya (opsional):**
  1. Tambahkan `clap` untuk CLI argument parsing.
  2. Tambahkan `crossterm` untuk interactive player (raw mode + interrupt `Space`/`1-4`/`[`/`]`).
  3. Tambahkan `reqwest` + `serde_json` + `base64` untuk Gemini Native Audio analyzer.

## Cara Pakai & Tes

```bash
cd apps/mendot-ringcutie-rs

# Jalankan unit tests
cargo test

# Build release binary (ukuran kecil!)
cargo build --release
ls -lh target/release/mendot-ringcutie-rs

# Jalankan dengan link atau file audio lokal
./target/release/mendot-ringcutie-rs --offline "https://youtu.be/VIDEO_ID"
./target/release/mendot-ringcutie-rs --offline --format m4r ./lagu.mp3
```
