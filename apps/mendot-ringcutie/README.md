# `mendot-ringcutie`

CLI tool untuk memotong lagu/ringtone (≤29.8 detik) secara interaktif menggunakan **Gemini Native Audio** atau mode **`--offline`** (`ffmpeg` `ebur128` loudness analysis), lengkap dengan normalisasi **`loudnorm`**, fade in/out, dan kontrol keyboard non-blocking.

## Kebutuhan Sistem
- **Bun** (saat menjalankan dari source)
- **`ffmpeg`** dan **`ffprobe`**
- **`yt-dlp`** (jika input berupa URL)
- **`afplay`** (bawaan macOS) atau **`ffplay`** (cross-platform)

## Penggunaan

```bash
# Mode offline (tanpa API key, analisis loudness via ffmpeg)
bun run ringcutie -- --offline "https://www.youtube.com/watch?v=VIDEO_ID"

# Dengan file audio lokal
bun run ringcutie -- --offline ./lagu.mp3

# Dengan Gemini Native Audio
export GEMINI_API_KEY="AIza..."
bun run ringcutie -- "https://www.youtube.com/watch?v=VIDEO_ID"

# Opsi format, durasi, & jumlah kandidat
bun run ringcutie -- --format m4r --max-duration 29.8 --clips 4 "URL"
```

## Opsi CLI
| Flag | Default | Keterangan |
| :--- | :--- | :--- |
| `--offline` | `false` | Gunakan analisis loudness `ffmpeg ebur128` (tanpa AI/API key) |
| `--provider <gemini\|offline>` | `gemini` (fallback `offline` jika `--offline`) | Pilih analyzer |
| `--model <id>` | `gemini-2.5-flash` | Model Gemini Native Audio |
| `--format <m4a\|m4r\|mp3>` | `m4a` | Format output klip |
| `--max-duration <detik>` | `29.8` | Batas maksimum durasi klip |
| `--clips <jumlah>` | `4` | Jumlah kandidat potongan (1–9) |
| `--fade-in <detik>` | `0.3` | Durasi fade-in |
| `--fade-out <detik>` | `0.8` | Durasi fade-out |
| `--no-loudnorm` | `false` | Matikan normalisasi `loudnorm=I=-14:TP=-1.5:LRA=11` |
| `--output-dir <path>` | `./clips` | Folder penyimpanan klip |
| `--no-cache` | `false` | Paksa download ulang |
| `--no-play` | `false` | Hanya potong tanpa membuka interactive player |
| `--help`, `-h` | — | Tampilkan bantuan |

## Kontrol Interactive Player
| Tombol | Aksi |
| :--- | :--- |
| `1`–`9` | Stop klip aktif & langsung putar klip tersebut |
| `Space` / `s` / `Esc` | Stop pemutaran tanpa keluar aplikasi |
| `[` / `]` | Geser titik mulai `-0.5s` / `+0.5s` & re-cut instan dari cache |
| `r` / `e` | Tampilkan klip aktif di Finder (`open -R` di macOS) |
| `q` | Keluar |
