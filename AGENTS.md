# AGENTS.md — `cli-daily-apps`

## Ringkasan Proyek
- **Nama Repo:** `aldifayol/cli-daily-apps` (monorepo multi-CLI, **public**)
- **Workspace Kerja Aktif:** `/Users/aldi/Developer/cvtar2018/cli-daily-apps` (user collaborator `cvtar2018`)
- **Catatan Penting:** Jangan mengubah `/Users/aldi/Developer/projects/cli-daily-apps` kecuali diminta eksplisit.
- **Tech Stack:** TypeScript + Bun (workspaces `apps/*`, zero runtime npm dependencies untuk startup instan & `bun build --compile`).
- **Branch Workflow (3-tier):** `feat/a` (aktif development) → `dev` (staging) → `main` (production).

## Daftar Aplikasi
| App | Path | Deskripsi | Status |
| :--- | :--- | :--- | :--- |
| `mendot-ringcutie` | `apps/mendot-ringcutie/` | CLI potong lagu/ringtone AI (Gemini Native Audio) + fallback `--offline` (`ffmpeg ebur128`), `loudnorm`, interactive player | MVP |
| `mendot-ringcutie-rs` | `apps/mendot-ringcutie-rs/` | Edisi Rust (zero-dep `std`, release binary ~600 KB) — pipeline `--offline` (`ebur128` + `loudnorm` + `yt-dlp` fallback) | Scaffold |

## Keputusan Arsitektur Kunci
1. **Multi-CLI Monorepo:** Setiap CLI berada di `apps/<nama-cli>/`. Folder `packages/` baru ditambahkan jika sudah ada CLI kedua yang membutuhkan shared helper.
2. **Audio Pipeline (`mendot-ringcutie`):**
   - Kirim audio ringan (mono, bitrate rendah) ke AI; tetap potong dari file asli hasil cache.
   - Normalisasi loudness di semua mode: `loudnorm=I=-14:TP=-1.5:LRA=11`.
   - Default max duration: `29.8` detik (aman untuk batas ≤30s ringtone iOS).
   - Mode `--offline`: analisis `ffmpeg` filter `ebur128=framelog=info` → sliding window + onset bonus + non-maximum suppression.
3. **Interactive Player:** Subprocess non-blocking (`afplay` di macOS / `ffplay` cross-platform) + raw mode keyboard (`Space`/`s`/`Esc` stop, `1-4` pindah klip, `[`/`]` nudge ±0.5s, `r` reveal Finder, `q` keluar) dengan cleanup handler `exit`/`SIGINT`/`SIGTERM`.
4. **Distribusi macOS:** Repo publik terpisah `aldifayol/homebrew-tap` berisi `Formula/ringcutie.rb` (`brew install aldifayol/tap/ringcutie`, `depends_on "ffmpeg"`, `"node"`, `"yt-dlp"`), auto-update via `.github/workflows/release-ringcutie.yml` saat push tag `v*` menggunakan secret `HOMEBREW_TAP_TOKEN`.

## Dokumentasi Hidup
- Indeks pusat: [`docs/INDEX.md`](./docs/INDEX.md)
