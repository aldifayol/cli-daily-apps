use std::process::Command;

use crate::types::{ClipCandidate, DownloadedTrack};

#[derive(Debug, Clone, PartialEq)]
pub struct LoudnessPoint {
    pub time: f64,
    pub momentary_lufs: f64,
}

/// Parses lines emitted by `ffmpeg -af ebur128=framelog=info`, e.g.:
/// `[Parsed_ebur128_0 @ 0x...] t: 1.29998   TARGET:-23 LUFS    M: -20.5 S: -22.1 ...`
pub fn parse_ebur128_log(output: &str) -> Vec<LoudnessPoint> {
    let mut points = Vec::new();

    for line in output.lines() {
        let Some(t_idx) = line.find("t:") else {
            continue;
        };
        let Some(m_idx) = line.find("M:") else {
            continue;
        };
        if m_idx <= t_idx {
            continue;
        }

        let t_token = line[t_idx + 2..].split_whitespace().next();
        let m_token = line[m_idx + 2..].split_whitespace().next();

        if let (Some(t_str), Some(m_str)) = (t_token, m_token) {
            if let (Ok(time), Ok(lufs)) = (t_str.parse::<f64>(), m_str.parse::<f64>()) {
                if time.is_finite() && lufs.is_finite() {
                    points.push(LoudnessPoint {
                        time,
                        momentary_lufs: lufs.max(-60.0),
                    });
                }
            }
        }
    }

    points
}

pub fn bucket_per_second(points: &[LoudnessPoint], total_duration: f64) -> Vec<f64> {
    let seconds = (total_duration.ceil() as usize).max(1);
    let mut sums = vec![0.0_f64; seconds];
    let mut counts = vec![0_u32; seconds];

    for pt in points {
        let idx = pt.time.floor() as isize;
        if idx < 0 || idx as usize >= seconds {
            continue;
        }
        sums[idx as usize] += pt.momentary_lufs;
        counts[idx as usize] += 1;
    }

    let mut buckets = Vec::with_capacity(seconds);
    let mut last_valid = -35.0_f64;
    for i in 0..seconds {
        if counts[i] > 0 {
            last_valid = sums[i] / f64::from(counts[i]);
        }
        buckets.push(last_valid);
    }
    buckets
}

pub fn select_high_energy_windows(
    per_second_lufs: &[f64],
    window_size: f64,
    clip_count: usize,
) -> Vec<ClipCandidate> {
    let total = per_second_lufs.len();
    let effective = (window_size.floor() as usize).clamp(1, total.max(1));

    if total <= effective {
        return vec![ClipCandidate {
            start: 0.0,
            end: total as f64,
            label: "Full Track".to_string(),
            reason: "Durasi lagu lebih pendek dari batas klip maksimum".to_string(),
            score: Some(1.0),
        }];
    }

    struct ScoredWindow {
        start: usize,
        end: usize,
        score: f64,
        avg_lufs: f64,
        onset_jump: f64,
    }

    let mut candidates = Vec::new();
    for start in 0..=(total - effective) {
        let end = start + effective;
        let avg_lufs = per_second_lufs[start..end].iter().sum::<f64>() / effective as f64;

        let lookback_start = start.saturating_sub(4);
        let before_avg = if start > lookback_start {
            per_second_lufs[lookback_start..start].iter().sum::<f64>()
                / (start - lookback_start) as f64
        } else {
            avg_lufs
        };

        let entry_end = (start + 4).min(total);
        let entry_avg = per_second_lufs[start..entry_end].iter().sum::<f64>()
            / (entry_end - start).max(1) as f64;
        let onset_jump = (entry_avg - before_avg).max(0.0);

        let intro_penalty = if start < 5 { 1.5 } else { 0.0 };
        let score = avg_lufs + onset_jump * 0.35 - intro_penalty;

        candidates.push(ScoredWindow {
            start,
            end,
            score,
            avg_lufs,
            onset_jump,
        });
    }

    candidates.sort_by(|a, b| b.score.total_cmp(&a.score));

    let min_gap = ((effective as f64 * 0.6).floor() as usize).max(12);
    let mut selected: Vec<ClipCandidate> = Vec::new();

    for cand in candidates {
        let overlaps = selected
            .iter()
            .any(|prev| (prev.start - cand.start as f64).abs() < min_gap as f64);
        if overlaps {
            continue;
        }

        let rank = selected.len() + 1;
        let drop_tag = if cand.onset_jump >= 3.0 {
            " + beat/energy drop"
        } else {
            ""
        };

        selected.push(ClipCandidate {
            start: cand.start as f64,
            end: cand.end as f64,
            label: format!("Peak Energi #{rank}"),
            reason: format!(
                "Rata-rata {:.1} LUFS{drop_tag} (analisis ebur128 lokal)",
                cand.avg_lufs
            ),
            score: Some((cand.score * 100.0).round() / 100.0),
        });

        if selected.len() >= clip_count {
            break;
        }
    }

    selected
}

pub fn analyze_offline(
    track: &DownloadedTrack,
    max_duration: f64,
    clip_count: usize,
) -> Result<Vec<ClipCandidate>, String> {
    let output = Command::new("ffmpeg")
        .args([
            "-hide_banner",
            "-nostats",
            "-i",
            &track.source_path,
            "-af",
            "ebur128=framelog=info",
            "-f",
            "null",
            "-",
        ])
        .output()
        .map_err(|e| format!("Gagal menjalankan ffmpeg ebur128: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("ffmpeg ebur128 gagal:\n{}", stderr.trim()));
    }

    let stderr = String::from_utf8_lossy(&output.stderr);
    let points = parse_ebur128_log(&stderr);
    if points.is_empty() {
        return Err("Log ebur128 kosong — tidak bisa menganalisis audio.".to_string());
    }

    let per_second = bucket_per_second(&points, track.duration);
    let window_size = max_duration.min(track.duration);
    Ok(select_high_energy_windows(
        &per_second,
        window_size,
        clip_count,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_ebur128_and_clamps_silence() {
        let sample = "\
[Parsed_ebur128_0 @ 0x1] t: 0.100   TARGET:-23 LUFS    M:-120.7 S:-120.7
[Parsed_ebur128_0 @ 0x1] t: 0.500   TARGET:-23 LUFS    M: -14.2 S: -18.5
[Parsed_ebur128_0 @ 0x1] t: 1.200   TARGET:-23 LUFS    M:  -9.8 S: -11.0
";
        let points = parse_ebur128_log(sample);
        assert_eq!(points.len(), 3);
        assert_eq!(points[0].momentary_lufs, -60.0);
        assert_eq!(points[1].momentary_lufs, -14.2);
        assert_eq!(points[2].momentary_lufs, -9.8);
    }

    #[test]
    fn selects_separated_loud_windows() {
        let energy: Vec<f64> = (0..120)
            .map(|sec| {
                if sec < 10 {
                    -32.0
                } else if (30..55).contains(&sec) {
                    -8.0
                } else if (80..108).contains(&sec) {
                    -7.0
                } else {
                    -20.0
                }
            })
            .collect();

        let clips = select_high_energy_windows(&energy, 20.0, 2);
        assert_eq!(clips.len(), 2);
        assert!((clips[0].start - clips[1].start).abs() >= 12.0);
    }
}
