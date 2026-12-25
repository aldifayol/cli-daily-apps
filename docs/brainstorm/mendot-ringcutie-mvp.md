# `mendot-ringcutie` — MVP Spec & Design Notes

- **Tanggal:** 2026-12-25
- **Status:** Active
- **App Path:** `apps/mendot-ringcutie/`

## Pipeline
`Paste URL / local file → preflight check → yt-dlp (cached) → Analyzer (Gemini Native Audio | --offline ebur128) → ffmpeg cut (loudnorm + fade + ≤29.8s) → Interactive Player`

## Keputusan Desain
1. **Zero runtime dependency:** Hanya memakai Bun API bawaan + `fetch` + binary sistem (`yt-dlp`, `ffmpeg`, `ffprobe`, `afplay`/`ffplay`).
2. **Audio ringan untuk AI, potong dari file asli:** Transcode sementara ke mono 32 kbps MP3 (atau Ogg Opus) sebelum dikirim ke Gemini API agar hemat token dan cepat.
3. **Normalisasi Loudness (`loudnorm`):** Selalu diterapkan (bisa dimatikan via `--no-loudnorm`) dengan target `I=-14:TP=-1.5:LRA=11` agar volume ringtone konsisten dan tidak clipping di speaker HP.
4. **Offline Fallback (`--offline`):** Ekstrak curve momentary loudness (`ebur128=framelog=info`) via `ffmpeg`, jalankan sliding window dengan bonus lonjakan energi (onset) dan non-maximum suppression (jarak minimum antar kandidat).
5. **Interactive Controls & Safe Cleanup:**
   - `Space` / `s` / `Esc`: stop klip aktif tanpa keluar CLI
   - `1–4`: pindah & putar klip pilihan langsung
   - `[` / `]`: geser titik mulai `-0.5s` / `+0.5s` lalu re-cut instan dari file asli cache
   - `r` / `e`: tampilkan file klip di Finder (`open -R` di macOS)
   - `q`: keluar
   - Signal handlers (`SIGINT`, `SIGTERM`, `exit`) selalu mematikan subprocess audio dan mengembalikan `setRawMode(false)`.
6. **Validasi & Clamping:** Output timestamp dari AI maupun offline wajib divalidasi (`start >= 0`, `end <= duration`, `end - start <= maxDuration`, deduplikasi).
7. **Config & API Key:** Prioritas `GEMINI_API_KEY` env var → `~/.config/mendot-ringcutie/config.json` (permission `0600`).

## Rencana Homebrew Tap (Post-MVP)
- Repo terpisah `aldifayol/homebrew-tap` (konvensi wajib Homebrew untuk `brew tap aldifayol/tap`).
- User install dengan `brew install aldifayol/tap/ringcutie` (otomatis menarik `ffmpeg`, `node`, & `yt-dlp`).
