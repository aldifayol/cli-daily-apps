use std::fs;
use std::path::Path;
use std::process::Command;

use crate::types::{ClipCandidate, DownloadedTrack, OutputFormat, RenderedClip, sanitize_filename};

#[derive(Debug, Clone)]
pub struct CutOptions {
    pub output_dir: String,
    pub format: OutputFormat,
    pub max_duration: f64,
    pub fade_in: f64,
    pub fade_out: f64,
    pub loudnorm: bool,
}

pub fn cut_clip(
    track: &DownloadedTrack,
    candidate: &ClipCandidate,
    index: usize,
    options: &CutOptions,
) -> Result<RenderedClip, String> {
    fs::create_dir_all(&options.output_dir)
        .map_err(|e| format!("Gagal membuat folder output {}: {e}", options.output_dir))?;

    let start = candidate.start.clamp(0.0, (track.duration - 1.0).max(0.0));
    let raw_end = candidate.end.min(track.duration);
    let duration = (raw_end - start).clamp(1.0, options.max_duration);

    let file_name = format!(
        "{}-clip-{}.{}",
        sanitize_filename(&track.title),
        index + 1,
        options.format.as_str()
    );
    let file_path = Path::new(&options.output_dir)
        .join(file_name)
        .display()
        .to_string();

    let mut filters = Vec::new();
    if options.loudnorm {
        filters.push("loudnorm=I=-14:TP=-1.5:LRA=11".to_string());
    }
    if options.fade_in > 0.0 {
        let fi = options.fade_in.min(duration / 3.0);
        filters.push(format!("afade=t=in:st=0:d={fi:.2}"));
    }
    if options.fade_out > 0.0 {
        let fo = options.fade_out.min(duration / 2.0);
        let fade_start = (duration - fo).max(0.0);
        filters.push(format!("afade=t=out:st={fade_start:.2}:d={fo:.2}"));
    }

    let mut args = vec![
        "-y".to_string(),
        "-hide_banner".to_string(),
        "-loglevel".to_string(),
        "error".to_string(),
        "-ss".to_string(),
        format!("{start:.2}"),
        "-t".to_string(),
        format!("{duration:.2}"),
        "-i".to_string(),
        track.source_path.clone(),
        "-vn".to_string(),
    ];

    if !filters.is_empty() {
        args.push("-af".to_string());
        args.push(filters.join(","));
    }

    match options.format {
        OutputFormat::Mp3 => args.extend(["-c:a", "libmp3lame", "-b:a", "192k", "-f", "mp3"].map(String::from)),
        OutputFormat::M4r => args.extend(["-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-f", "ipod"].map(String::from)),
        OutputFormat::M4a => args.extend(["-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-f", "mp4"].map(String::from)),
    }

    args.push(file_path.clone());

    let output = Command::new("ffmpeg")
        .args(&args)
        .output()
        .map_err(|e| format!("Gagal menjalankan ffmpeg: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!(
            "ffmpeg gagal memotong klip #{}: {}",
            index + 1,
            stderr.trim()
        ));
    }

    let mut updated = candidate.clone();
    updated.start = (start * 10.0).round() / 10.0;
    updated.end = ((start + duration) * 10.0).round() / 10.0;

    Ok(RenderedClip {
        candidate: updated,
        file_path,
        duration: (duration * 10.0).round() / 10.0,
    })
}
