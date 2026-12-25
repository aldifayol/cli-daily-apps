use std::env;
use std::path::PathBuf;

pub fn which(bin: &str) -> Option<PathBuf> {
    let path_var = env::var_os("PATH")?;
    for dir in env::split_paths(&path_var) {
        let candidate = dir.join(bin);
        if candidate.is_file() {
            return Some(candidate);
        }
        #[cfg(target_os = "windows")]
        {
            let exe = dir.join(format!("{bin}.exe"));
            if exe.is_file() {
                return Some(exe);
            }
        }
    }
    None
}

fn install_hint(tool: &str) -> &'static str {
    if cfg!(target_os = "macos") {
        match tool {
            "ffmpeg" => "brew install ffmpeg",
            _ => "brew install yt-dlp",
        }
    } else if cfg!(target_os = "windows") {
        match tool {
            "ffmpeg" => "winget install Gyan.FFmpeg",
            _ => "winget install yt-dlp.yt-dlp",
        }
    } else {
        match tool {
            "ffmpeg" => "sudo apt install ffmpeg   # atau brew install ffmpeg",
            _ => "pipx install yt-dlp   # atau brew install yt-dlp",
        }
    }
}

pub fn run_preflight(require_yt_dlp: bool) -> Result<(), String> {
    let mut missing = Vec::new();

    if which("ffmpeg").is_none() || which("ffprobe").is_none() {
        missing.push(format!(
            "- ffmpeg/ffprobe belum terpasang. Install: {}",
            install_hint("ffmpeg")
        ));
    }

    if require_yt_dlp && which("yt-dlp").is_none() {
        missing.push(format!(
            "- yt-dlp belum terpasang. Install: {}",
            install_hint("yt-dlp")
        ));
    }

    if !missing.is_empty() {
        return Err(format!(
            "Dependency sistem kurang:\n{}\n\nSetelah install, jalankan ulang perintah ini.",
            missing.join("\n")
        ));
    }

    Ok(())
}
