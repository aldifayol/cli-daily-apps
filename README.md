# cli-daily-apps

Monorepo kumpulan CLI tool harian berbasis **TypeScript + Bun**.

## Apps

- [`apps/mendot-ringcutie`](./apps/mendot-ringcutie/README.md) — CLI pemotong lagu/ringtone berbasis AI (Gemini Native Audio) + mode `--offline` (`ffmpeg` loudness curve), normalisasi `loudnorm`, dan player interaktif.

## Quick Start

```bash
# Jalankan mendot-ringcutie (mode offline)
bun run ringcutie -- --offline "https://www.youtube.com/watch?v=VIDEO_ID"

# Jalankan dengan Gemini Native Audio
export GEMINI_API_KEY="your-key"
bun run ringcutie -- "https://www.youtube.com/watch?v=VIDEO_ID"

# Jalankan unit test
bun test
```

## Dokumentasi

Lihat [`docs/INDEX.md`](./docs/INDEX.md) dan [`AGENTS.md`](./AGENTS.md).
