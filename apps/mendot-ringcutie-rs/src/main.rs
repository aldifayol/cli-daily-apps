mod analyzer;
mod cutter;
mod downloader;
mod preflight;
mod types;

use std::env;
use std::process;

use analyzer::analyze_offline;
use cutter::{CutOptions, cut_clip};
use downloader::{acquire_track, is_url};
use preflight::run_preflight;
use types::{OutputFormat, format_timestamp};

struct CliOptions {
    input: String,
    format: OutputFormat,
    max_duration: f64,
    clips: usize,
    fade_in: f64,
    fade_out: f64,
    loudnorm: bool,
    output_dir: String,
    help: bool,
}

fn print_help() {
    println!(
        "\
mendot-ringcutie-rs — Versi Rust pemotong lagu/ringtone (offline ebur128 + loudnorm)

Pemakaian:
  mendot-ringcutie-rs [opsi] <url-atau-path-audio>

Opsi:
  --offline                Mode analisis lokal ffmpeg ebur128 (default pada scaffold ini)
  --format <m4a|m4r|mp3>   Format output (default: m4a)
  --max-duration <detik>   Maks durasi klip (default: 29.8)
  --clips <jumlah>         Jumlah kandidat klip 1-9 (default: 4)
  --fade-in <detik>        Durasi fade-in (default: 0.3)
  --fade-out <detik>       Durasi fade-out (default: 0.8)
  --no-loudnorm            Matikan normalisasi loudnorm (-14 LUFS)
  --output-dir <path>      Folder hasil potongan (default: ./clips)
  -h, --help               Tampilkan bantuan ini"
    );
}

fn parse_args(args: &[String]) -> Result<CliOptions, String> {
    let mut opts = CliOptions {
        input: String::new(),
        format: OutputFormat::M4a,
        max_duration: 29.8,
        clips: 4,
        fade_in: 0.3,
        fade_out: 0.8,
        loudnorm: true,
        output_dir: "./clips".to_string(),
        help: false,
    };

    let mut i = 0;
    while i < args.len() {
        let arg = args[i].as_str();
        match arg {
            "-h" | "--help" => {
                opts.help = true;
                return Ok(opts);
            }
            "--offline" => {}
            "--no-loudnorm" => opts.loudnorm = false,
            "--format" => {
                i += 1;
                let val = args.get(i).ok_or("--format membutuhkan nilai")?;
                opts.format = OutputFormat::parse(val)?;
            }
            "--max-duration" => {
                i += 1;
                let val = args.get(i).ok_or("--max-duration membutuhkan nilai")?;
                let parsed: f64 = val
                    .parse()
                    .map_err(|_| "--max-duration harus berupa angka")?;
                if !(3.0..=180.0).contains(&parsed) {
                    return Err("--max-duration harus antara 3 dan 180 detik".to_string());
                }
                opts.max_duration = parsed;
            }
            "--clips" => {
                i += 1;
                let val = args.get(i).ok_or("--clips membutuhkan nilai")?;
                let parsed: usize = val.parse().map_err(|_| "--clips harus berupa angka")?;
                if !(1..=9).contains(&parsed) {
                    return Err("--clips harus antara 1 dan 9".to_string());
                }
                opts.clips = parsed;
            }
            "--fade-in" => {
                i += 1;
                let val = args.get(i).ok_or("--fade-in membutuhkan nilai")?;
                opts.fade_in = val
                    .parse::<f64>()
                    .map_err(|_| "--fade-in harus berupa angka")?
                    .max(0.0);
            }
            "--fade-out" => {
                i += 1;
                let val = args.get(i).ok_or("--fade-out membutuhkan nilai")?;
                opts.fade_out = val
                    .parse::<f64>()
                    .map_err(|_| "--fade-out harus berupa angka")?
                    .max(0.0);
            }
            "--output-dir" => {
                i += 1;
                opts.output_dir = args
                    .get(i)
                    .ok_or("--output-dir membutuhkan nilai")?
                    .clone();
            }
            other if other.starts_with('-') => {
                return Err(format!("Opsi tidak dikenal: {other}"));
            }
            other => {
                if opts.input.is_empty() {
                    opts.input = other.to_string();
                } else {
                    return Err(format!("Argumen berlebih: {other}"));
                }
            }
        }
        i += 1;
    }

    Ok(opts)
}

fn run() -> Result<(), String> {
    let args: Vec<String> = env::args().skip(1).collect();
    let opts = parse_args(&args)?;

    if opts.help || opts.input.is_empty() {
        print_help();
        return if opts.help {
            Ok(())
        } else {
            Err("Masukkan URL lagu atau path file audio lokal.".to_string())
        };
    }

    run_preflight(is_url(&opts.input))?;

    println!("→ Mengambil audio: {}", opts.input);
    let track = acquire_track(&opts.input)?;
    println!(
        "✓ Audio siap: {} ({})",
        track.title,
        format_timestamp(track.duration)
    );

    println!("→ Menganalisis kandidat potongan (offline ebur128)...");
    let candidates = analyze_offline(&track, opts.max_duration, opts.clips)?;

    let cut_opts = CutOptions {
        output_dir: opts.output_dir.clone(),
        format: opts.format,
        max_duration: opts.max_duration,
        fade_in: opts.fade_in,
        fade_out: opts.fade_out,
        loudnorm: opts.loudnorm,
    };

    println!(
        "→ Memotong {} klip (.{}, loudnorm={})...",
        candidates.len(),
        cut_opts.format.as_str(),
        if cut_opts.loudnorm { "ON" } else { "OFF" }
    );

    for (idx, candidate) in candidates.iter().enumerate() {
        let clip = cut_clip(&track, candidate, idx, &cut_opts)?;
        println!(
            "  [{}] {}: {} → {} ({:.1}s) -> {}",
            idx + 1,
            clip.candidate.label,
            format_timestamp(clip.candidate.start),
            format_timestamp(clip.candidate.end),
            clip.duration,
            clip.file_path
        );
    }

    println!("\nSelesai. File klip tersimpan di: {}", cut_opts.output_dir);
    Ok(())
}

fn main() {
    if let Err(err) = run() {
        eprintln!("\n✖ Error: {err}");
        process::exit(1);
    }
}
