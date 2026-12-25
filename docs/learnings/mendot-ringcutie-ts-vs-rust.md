# Panduan Belajar: `mendot-ringcutie` (TypeScript + Bun vs Rust)

- **Tanggal:** 2026-12-26
- **Status:** Active
- **Target Pembaca:** Developer yang ingin memahami arsitektur CLI audio dan membandingkan implementasi **TypeScript + Bun** dengan **Rust**.

---

## 1. Gambaran Besar & Perbandingan Cepat

Kedua versi menjalankan pipeline inti yang sama:

```text
URL / file lokal
  → preflight check (ffmpeg, ffprobe, yt-dlp)
  → yt-dlp + auto JS runtime (node → deno → bun → quickjs) + cache
  → analyzer (--offline: ffmpeg ebur128=framelog=info | Gemini Native Audio di versi TS)
  → ffmpeg cut (loudnorm=I=-14:TP=-1.5:LRA=11 + fade in/out + clamp ≤29.8s)
  → interactive player (saat ini baru di versi TS)
```

| Aspek | `apps/mendot-ringcutie` (TS + Bun) | `apps/mendot-ringcutie-rs` (Rust) |
| :--- | :--- | :--- |
| **Status** | MVP lengkap (Gemini + `--offline` + interactive player) | Scaffold (pipeline `--offline` lengkap, zero dependency) |
| **Dependency Runtime** | Zero npm package (Bun built-in + `fetch`) | Zero external crate (murni `std`) |
| **Waktu Compile Release** | Cepat via `bun build --compile` | ~0.9 detik (`cargo build --release`) |
| **Ukuran Binary Release** | Besar (~60–100 MB, ikut membawa runtime Bun) | **~600 KB (0.6 MB)** |
| **Interactive Player** | Sudah ada (`afplay`/`ffplay` + raw mode) | Belum (kandidat belajar: crate `crossterm`) |
| **AI Native Audio** | Sudah ada (`gemini-2.5-flash` via `fetch`) | Belum (kandidat belajar: `reqwest` + `serde_json` + `base64`) |

---

## 2. Peta Modul (Side-by-Side)

| Tanggung Jawab | TypeScript (`apps/mendot-ringcutie/src/`) | Rust (`apps/mendot-ringcutie-rs/src/`) |
| :--- | :--- | :--- |
| Entrypoint & CLI parser | `index.ts` | `main.rs` |
| Tipe data & helper | `types.ts` | `types.rs` |
| Preflight dependency check | `preflight.ts` | `preflight.rs` |
| Download `yt-dlp` & cache | `downloader.ts` | `downloader.rs` |
| Analisis loudness `--offline` | `analyzer/offline.ts` | `analyzer.rs` |
| Normalisasi & validasi klip | `analyzer/index.ts` | `cutter.rs` / `analyzer.rs` |
| Analisis Gemini Native Audio | `analyzer/gemini.ts` | *(belum diport)* |
| Pemotongan `ffmpeg` + `loudnorm` | `cutter.ts` | `cutter.rs` |
| Player interaktif non-blocking | `player.ts` | *(belum diport)* |
| Config & API key | `config.ts` | *(belum diport)* |

---

## 3. Konsep Kunci yang Dipelajari di Kedua Bahasa

### A. Error Handling: `throw` / `try-catch` vs `Result<T, String>`
- **TypeScript:** menggunakan exception (`throw new Error(...)`), ditangkap di level atas `main().catch(...)`.
- **Rust:** setiap fungsi yang bisa gagal mengembalikan `Result<T, String>` dan diteruskan dengan operator **`?`**. Tidak ada exception tersembunyi — semua jalur error terlihat di signature fungsi.

### B. Menjalankan Subprocess (`ffmpeg`, `ffprobe`, `yt-dlp`)
- **TypeScript (Bun):** `Bun.spawn([...], { stdout: "pipe", stderr: "pipe" })` yang berjalan async (`await Promise.all([stdout, stderr, exited])`).
- **Rust (`std::process::Command`):** `Command::new("ffmpeg").args([...]).output()` yang sinkron & langsung menangkap `status`, `stdout`, dan `stderr`.

### C. Parsing Log `ffmpeg ebur128=framelog=info`
- **Pelajaran penting di dunia nyata:** di `ffmpeg` versi modern (`Lavf63`), `ebur128=framelog=verbose` menyembunyikan baris per-frame kecuali `-loglevel verbose` ikut diset. Menggunakan **`ebur128=framelog=info`** membuat log `t: ... M: ...` langsung terbaca di stderr.
- **TypeScript:** memakai regex `/\bt:\s*(\d+(?:\.\d+)?)\b.*?\bM:\s*(-?\d+(?:\.\d+)?)/`.
- **Rust (tanpa crate `regex`):** memakai string slicing sederhana (`line.find("t:")` dan `line.find("M:")`) sehingga binary tetap 600 KB tanpa menarik library regex berat.

### D. `yt-dlp` & JS Runtime Fallback
- `yt-dlp 2026.x` memerlukan JS runtime (`node`/`deno`/`bun`/`quickjs`) untuk menyelesaikan tantangan signature YouTube (kalau tidak, muncul `HTTP Error 403: Forbidden`).
- **Pelajaran penting dari bug nyata:** jangan berhenti (`break`) pada runtime pertama yang ketemu. Di mesin lokal, `deno 2.1.7` terpasang tetapi ditolak `yt-dlp` — sehingga mengirim **semua** runtime yang terdeteksi dengan urutan `node` → `deno` → `bun` → `quickjs` membuat `yt-dlp` otomatis memakai `node` yang valid.

### E. Dua Peran "Loudness" di `ffmpeg`
1. **Deteksi `--offline` (`ebur128`):** mengukur momentary LUFS per frame → dirata-rata per detik → dicari jendela energi tertinggi (`sliding window`) + bonus lonjakan energi (`onset drop`) + *non-maximum suppression* agar klip tidak menumpuk.
2. **Normalisasi output (`loudnorm`):** filter `loudnorm=I=-14:TP=-1.5:LRA=11` diterapkan saat memotong file akhir supaya volume ringtone konsisten dan aman dari clipping di speaker HP.

### F. Interactive Player & Cleanup Terminal (Versi TS)
- Menjalankan `afplay` (macOS) atau `ffplay` (cross-platform) sebagai child process non-blocking.
- Membaca tombol keyboard dalam `raw mode` (`1–9`, `Space`/`s`/`Esc` stop tanpa keluar, `[`/`]` nudge `±0.5s` + re-cut instan, `r`/`e` reveal Finder, `q` keluar).
- **Wajib** mendaftarkan cleanup handler untuk `SIGINT`, `SIGTERM`, dan `exit` supaya tidak meninggalkan proses audio yatim di background atau terminal macet di raw mode.

---

## 4. Roadmap Belajar Rust Berikutnya

Jika ingin melanjutkan `apps/mendot-ringcutie-rs/` sampai setara dengan versi TypeScript:
1. **Milestone 1 (`crossterm`):** port `player.ts` ke Rust agar `mendot-ringcutie-rs` punya interactive player & kontrol interrupt tanpa `Ctrl+C`. *(Bonus belajar: `Drop` trait di Rust sangat cocok untuk menjamin terminal selalu kembali normal meski terjadi panic!)*
2. **Milestone 2 (`clap`):** ganti parser argumen manual di `main.rs` dengan derive macro `#[derive(Parser)]`.
3. **Milestone 3 (`reqwest` + `serde_json` + `base64`):** port `analyzer/gemini.ts` untuk dukungan Gemini Native Audio.
4. **Milestone 4 (Rilis Homebrew):** arahkan `.github/workflows/release-ringcutie.yml` ke binary Rust (atau pertimbangkan menyederhanakan nama formula menjadi `ringcutie`).
