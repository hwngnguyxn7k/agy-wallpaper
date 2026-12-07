use agy_wallpaper::builder::{build_payload, list_themes, BuildOptions};
use agy_wallpaper::cdp::verify_live;
use agy_wallpaper::daemon::{run as run_daemon, DaemonOptions};
use agy_wallpaper::installer::{
    install, print_status, start_daemon, stop_daemon, sync_installed_payload, uninstall,
};
use agy_wallpaper::paths::{resolve_runtime_paths, AppPaths};
use agy_wallpaper::sys::process_memory_stats;
use std::env;
use std::path::PathBuf;
use std::process::ExitCode;

fn print_help() {
    println!(
        r#"agy-wallpaper v{} — Ultra-Low-RAM Rust CDP Wallpaper & Glass Engine for Antigravity 2.38+

USAGE:
  agy-wallpaper <COMMAND> [OPTIONS]

COMMANDS:
  build       Compile themes/themes.json + engine/core.js -> dist/wallpaper_payload.js (Lazy HTTP)
                [--themes <path>] [--engine <path>] [--out <path>]
  daemon      Run CDP wallpaper daemon + Local HTTP Media Server in foreground (Ctrl+C to stop)
                [--watch-themes]
  start       Launch silent background Rust daemon (zero console window)
                [--watch-themes]
  stop        Stop running background daemon
  status      Show daemon PID, live RAM usage, payload status, and CDP port
  install     Build & install runtime into ~/.gemini/antigravity/agy-wallpaper/, register auto-start, and start daemon
                [--no-startup] [--watch-themes] [--in-place]
  uninstall   Remove auto-start, stop daemon, remove installed binaries, and restore Antigravity UI
                [--purge]  (also delete saved wallpaper_config.json and user_media)
  verify      Live CDP inspection (themeActive, zero live blur, zero :has(), sidebar trigger)
  themes      List all configured presets in themes/themes.json

GLOBAL OPTIONS:
  --root <dir>    Override repository root directory (default: auto-detected)
  -h, --help      Show this help message
  -V, --version   Show version"#,
        env!("CARGO_PKG_VERSION")
    );
}

fn take_value(args: &[String], idx: &mut usize, flag: &str) -> Result<String, String> {
    *idx += 1;
    args.get(*idx)
        .cloned()
        .ok_or_else(|| format!("Missing value for {flag}"))
}

fn run_cli() -> Result<ExitCode, String> {
    let raw_args: Vec<String> = env::args().skip(1).collect();
    if raw_args.is_empty() {
        print_help();
        return Ok(ExitCode::SUCCESS);
    }

    let mut explicit_root: Option<PathBuf> = None;
    let mut filtered: Vec<String> = Vec::with_capacity(raw_args.len());
    let mut i = 0;
    while i < raw_args.len() {
        match raw_args[i].as_str() {
            "--root" => {
                let val = take_value(&raw_args, &mut i, "--root")?;
                explicit_root = Some(PathBuf::from(val));
            }
            "-h" | "--help" => {
                print_help();
                return Ok(ExitCode::SUCCESS);
            }
            "-V" | "--version" => {
                println!("agy-wallpaper {}", env!("CARGO_PKG_VERSION"));
                return Ok(ExitCode::SUCCESS);
            }
            other => filtered.push(other.to_string()),
        }
        i += 1;
    }

    let Some(cmd) = filtered.first().map(String::as_str) else {
        print_help();
        return Ok(ExitCode::SUCCESS);
    };
    let rest = &filtered[1..];
    let source_paths = AppPaths::discover(explicit_root.as_deref());
    let runtime_paths = resolve_runtime_paths(explicit_root.as_deref());

    match cmd {
        "build" => {
            let mut opts = BuildOptions {
                themes_path: source_paths.themes_json.clone(),
                engine_path: source_paths.engine_js.clone(),
                out_path: source_paths.payload_js.clone(),
            };
            let mut idx = 0;
            let mut custom_out = false;
            while idx < rest.len() {
                match rest[idx].as_str() {
                    "--themes" => opts.themes_path = PathBuf::from(take_value(rest, &mut idx, "--themes")?),
                    "--engine" => opts.engine_path = PathBuf::from(take_value(rest, &mut idx, "--engine")?),
                    "--out" => {
                        opts.out_path = PathBuf::from(take_value(rest, &mut idx, "--out")?);
                        custom_out = true;
                    }
                    other => return Err(format!("Unknown build option: {other}")),
                }
                idx += 1;
            }
            let rep = build_payload(&opts).map_err(|e| e.to_string())?;
            println!(
                "[build] Built {} ({:.1} KB in {} ms) with {} preset(s): {}",
                rep.out_path.display(),
                rep.size_bytes as f64 / 1024.0,
                rep.elapsed_ms,
                rep.theme_names.len(),
                rep.theme_names.join(", ")
            );
            if !custom_out {
                if let Some(synced) = sync_installed_payload(&source_paths) {
                    println!("[build] Synced payload to installed runtime: {}", synced.display());
                }
            }
            Ok(ExitCode::SUCCESS)
        }
        "daemon" => {
            let watch_themes = rest.iter().any(|a| a == "--watch-themes");
            run_daemon(DaemonOptions {
                paths: runtime_paths,
                echo_stdout: true,
                watch_themes,
            })
            .map_err(|e| e.to_string())?;
            Ok(ExitCode::SUCCESS)
        }
        "start" => {
            let watch_themes = rest.iter().any(|a| a == "--watch-themes");
            let pid = start_daemon(&runtime_paths, watch_themes).map_err(|e| e.to_string())?;
            let ram = process_memory_stats(pid)
                .map(|m| format!(" ({:.2} MB RAM)", m.working_set_kb as f64 / 1024.0))
                .unwrap_or_default();
            println!("[start] Rust daemon running silently (PID {pid}){ram}.");
            Ok(ExitCode::SUCCESS)
        }
        "stop" => {
            match stop_daemon(&runtime_paths).map_err(|e| e.to_string())? {
                Some(pid) => println!("[stop] Stopped daemon (PID {pid})."),
                None => println!("[stop] Daemon is not running."),
            }
            Ok(ExitCode::SUCCESS)
        }
        "status" => {
            print_status(&runtime_paths);
            Ok(ExitCode::SUCCESS)
        }
        "install" => {
            let no_startup = rest.iter().any(|a| a == "--no-startup");
            let watch_themes = rest.iter().any(|a| a == "--watch-themes");
            let in_place = rest.iter().any(|a| a == "--in-place");
            install(&source_paths, no_startup, watch_themes, in_place)
                .map_err(|e| e.to_string())?;
            Ok(ExitCode::SUCCESS)
        }
        "uninstall" => {
            let purge = rest.iter().any(|a| a == "--purge");
            uninstall(&runtime_paths, purge).map_err(|e| e.to_string())?;
            Ok(ExitCode::SUCCESS)
        }
        "verify" => {
            let outcome = verify_live().map_err(|e| e.to_string())?;
            println!(
                "{}",
                serde_json::to_string_pretty(&outcome.results).unwrap_or_default()
            );
            if outcome.themed_count == 0 {
                eprintln!("[verify] FAIL: #agy-wp-style not active on any page.");
                return Ok(ExitCode::from(1));
            }
            if outcome.has_live_blur {
                eprintln!("[verify] FAIL: Detected backdrop-filter blur rule in injected style or modal.");
                return Ok(ExitCode::from(1));
            }
            if outcome.has_has_selector {
                eprintln!("[verify] FAIL: Detected :has() selector in injected style.");
                return Ok(ExitCode::from(1));
            }
            println!(
                "[verify] PASS: {}/{} page(s) active on CDP port {} with zero live blur and zero :has().",
                outcome.themed_count, outcome.total_count, outcome.port
            );
            Ok(ExitCode::SUCCESS)
        }
        "themes" => {
            let themes_file = if source_paths.themes_json.is_file() {
                &source_paths.themes_json
            } else {
                &runtime_paths.themes_json
            };
            let list = list_themes(themes_file).map_err(|e| e.to_string())?;
            println!("Configured presets ({}):", list.len());
            for item in list {
                let mode = if item.is_light { "light" } else { "dark" };
                let kind = if item.has_video {
                    "video-live"
                } else if item.has_wallpaper {
                    "image"
                } else {
                    "pure-css"
                };
                println!("  - {} [{}, {}] — {}", item.name, mode, kind, item.concept);
            }
            Ok(ExitCode::SUCCESS)
        }
        other => Err(format!(
            "Unknown command '{other}'. Run 'agy-wallpaper --help' for usage."
        )),
    }
}

fn main() -> ExitCode {
    match run_cli() {
        Ok(code) => code,
        Err(err) => {
            eprintln!("[agy-wallpaper] Error: {err}");
            ExitCode::from(1)
        }
    }
}
