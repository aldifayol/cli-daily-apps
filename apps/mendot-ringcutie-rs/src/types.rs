#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OutputFormat {
    M4a,
    M4r,
    Mp3,
}

impl OutputFormat {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::M4a => "m4a",
            Self::M4r => "m4r",
            Self::Mp3 => "mp3",
        }
    }

    pub fn parse(value: &str) -> Result<Self, String> {
        match value.to_ascii_lowercase().as_str() {
            "m4a" => Ok(Self::M4a),
            "m4r" => Ok(Self::M4r),
            "mp3" => Ok(Self::Mp3),
            other => Err(format!(
                "Format tidak valid: {other} (gunakan m4a, m4r, atau mp3)"
            )),
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct ClipCandidate {
    pub start: f64,
    pub end: f64,
    pub label: String,
    pub reason: String,
    pub score: Option<f64>,
}

#[derive(Debug, Clone)]
pub struct RenderedClip {
    pub candidate: ClipCandidate,
    pub file_path: String,
    pub duration: f64,
}

#[derive(Debug, Clone)]
pub struct DownloadedTrack {
    pub title: String,
    pub source_path: String,
    pub duration: f64,
}

pub fn format_timestamp(seconds: f64) -> String {
    let safe = seconds.max(0.0);
    let mins = (safe / 60.0).floor() as u64;
    let secs = (safe % 60.0).floor() as u64;
    let tenths = ((safe - safe.floor()) * 10.0).floor() as u64;
    format!("{mins:02}:{secs:02}.{tenths}")
}

pub fn sanitize_filename(name: &str) -> String {
    let mut out = String::with_capacity(name.len());
    let mut last_dash = false;

    for ch in name.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            last_dash = false;
        } else if (ch.is_whitespace() || ch == '-' || ch == '_') && !out.is_empty() && !last_dash {
            out.push('-');
            last_dash = true;
        }
    }

    let trimmed = out.trim_matches('-').to_string();
    let fallback = if trimmed.is_empty() {
        "ringtone".to_string()
    } else {
        trimmed
    };
    fallback.chars().take(60).collect()
}
