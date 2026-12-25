use std::collections::hash_map::DefaultHasher;
use std::fs;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::process::Command;

use crate::preflight::which;
use crate::types::DownloadedTrack;

/// Unescape shell-escaped query characters from pasted URLs (e.g. \?, \=, \&).
pub fn sanitize_url(raw: &str) -> String {
    let trimmed = raw.trim();
    let mut out = String::with_capacity(trimmed.len());
    let mut chars = trimmed.chars().peekable();

    while let Some(ch) = chars.next() {
        if ch == '\\'
            && matches!(chars.peek(), Some('?' | '=' | '&'))
        {
            if let Some(next) = chars.next() {
                out.push(next);
            }
        } else {
            out.push(ch);
        }
    }

    out
}

pub fn is_url(input: &str) -> bool {
    let cleaned = sanitize_url(input);
    cleaned.starts_with("http://") || cleaned.starts_with("https://")
}

/// Pass all detected JS runtimes without stopping early so yt-dlp can fall back
/// if an older Deno binary is skipped.
pub fn detect_js_runtime_args() -> Vec<String> {
    let candidates = [
        ("node", "node"),
        ("deno", "deno"),
        ("bun", "bun"),
        ("quickjs", "qjs"),
    ];

    let mut args = Vec::new();
    for (name, bin) in candidates {
        if let Some(path) = which(bin) {
            args.push("--js-runtimes".to_string());
            args.push(format!("{name}:{}", path.display()));
        }
    }
    args
}

pub fn probe_duration(file_path: &str) -> Result<f64, String> {
    let output = Command::new("ffprobe")
        .args([
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            file_path,
        ])
        .output()
        .map_err(|e| format!("Gagal menjalankan ffprobe: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("ffprobe gagal membaca durasi: {}", stderr.trim()));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    stdout
        .trim()
        .parse::<f64>()
        .ok()
        .filter(|d| d.is_finite() && *d > 0.0)
        .ok_or_else(|| format!("Durasi audio tidak valid untuk: {file_path}"))
}

fn short_hash(value: &str) -> String {
    let mut hasher = DefaultHasher::new();
    value.hash(&mut hasher);
    format!("{:012x}", hasher.finish())
}

fn cache_root() -> PathBuf {
    if let Ok(xdg) = std::env::var("XDG_CACHE_HOME") {
        PathBuf::from(xdg).join("mendot-ringcutie-rs").join("tracks")
    } else if let Ok(home) = std::env::var("HOME") {
        PathBuf::from(home)
            .join(".cache")
            .join("mendot-ringcutie-rs")
            .join("tracks")
    } else {
        std::env::temp_dir().join("mendot-ringcutie-rs").join("tracks")
    }
}

pub fn acquire_track(input: &str) -> Result<DownloadedTrack, String> {
    let cleaned = sanitize_url(input);

    if !is_url(&cleaned) {
        let path = Path::new(&cleaned);
        if !path.is_file() {
            return Err(format!("File audio lokal tidak ditemukan: {cleaned}"));
        }
        let abs = fs::canonicalize(path)
            .map_err(|e| format!("Gagal membaca path file: {e}"))?
            .display()
            .to_string();
        let duration = probe_duration(&abs)?;
        let title = path
            .file_stem()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "ringtone".to_string());
        return Ok(DownloadedTrack {
            title,
            source_path: abs,
            duration,
        });
    }

    let track_dir = cache_root().join(short_hash(&cleaned));
    fs::create_dir_all(&track_dir)
        .map_err(|e| format!("Gagal membuat folder cache {}: {e}", track_dir.display()))?;

    let mut args = vec!["--no-playlist".to_string()];
    args.extend(detect_js_runtime_args());
    args.extend([
        "-f".to_string(),
        "bestaudio/best".to_string(),
        "--print".to_string(),
        "%(title)s".to_string(),
        "-o".to_string(),
        track_dir.join("audio.%(ext)s").display().to_string(),
        cleaned,
    ]);

    let output = Command::new("yt-dlp")
        .args(&args)
        .output()
        .map_err(|e| format!("Gagal menjalankan yt-dlp: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("yt-dlp gagal mengunduh audio:\n{}", stderr.trim()));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let title = stdout
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .unwrap_or("ringtone")
        .to_string();

    let audio_path = fs::read_dir(&track_dir)
        .map_err(|e| format!("Gagal membaca folder cache: {e}"))?
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .find(|p| {
            p.file_name()
                .map(|n| {
                    let s = n.to_string_lossy();
                    s.starts_with("audio.") && !s.ends_with(".part")
                })
                .unwrap_or(false)
        })
        .ok_or_else(|| {
            format!(
                "File audio hasil download tidak ditemukan di: {}",
                track_dir.display()
            )
        })?;

    let source_path = audio_path.display().to_string();
    let duration = probe_duration(&source_path)?;

    Ok(DownloadedTrack {
        title,
        source_path,
        duration,
    })
}
