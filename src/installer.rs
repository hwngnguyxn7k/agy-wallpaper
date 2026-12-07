use crate::builder::{build_payload, BuildOptions};
use crate::cdp::{cleanup_open_pages, fetch_targets, filter_antigravity_pages};
use crate::paths::{
    cli_binary_name, daemon_binary_name, default_install_dir, is_installed_runtime, read_port_info,
    resolve_daemon_exe, resolve_daemon_exe_for, resolve_port_file, AppPaths,
};
use crate::sys::{is_pid_alive, process_memory_stats, spawn_detached, terminate_pid};
use crate::Result;
use std::fs;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::Duration;

#[cfg(target_os = "macos")]
const SERVICE_LABEL: &str = "io.antigravity.wallpaper";
#[cfg(all(unix, not(target_os = "macos")))]
const SYSTEMD_UNIT: &str = "agy-wallpaper.service";
#[cfg(windows)]
const WIN_TASK_NAME: &str = "AgyWallpaperDaemon";

pub fn read_running_pid(paths: &AppPaths) -> Option<u32> {
    let raw = fs::read_to_string(&paths.pid_file).ok()?;
    let pid: u32 = raw.trim().parse().ok()?;
    if pid > 0 && is_pid_alive(pid) {
        Some(pid)
    } else {
        None
    }
}

pub fn stop_daemon(paths: &AppPaths) -> Result<Option<u32>> {
    if !paths.pid_file.is_file() {
        return Ok(None);
    }
    let raw = fs::read_to_string(&paths.pid_file).unwrap_or_default();
    let pid: u32 = raw.trim().parse().unwrap_or(0);
    let stopped = if pid > 0 && is_pid_alive(pid) {
        terminate_pid(pid);
        for _ in 0..10 {
            thread::sleep(Duration::from_millis(80));
            if !is_pid_alive(pid) {
                break;
            }
        }
        Some(pid)
    } else {
        None
    };
    let _ = fs::remove_file(&paths.pid_file);
    Ok(stopped)
}

#[cfg(windows)]
fn decode_schtasks_xml(bytes: &[u8]) -> String {
    if bytes.starts_with(&[0xFF, 0xFE]) {
        let u16s: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .collect();
        String::from_utf16_lossy(&u16s)
    } else if bytes.len() >= 4 && bytes[1] == 0 && bytes[3] == 0 {
        let u16s: Vec<u16> = bytes
            .chunks_exact(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .collect();
        String::from_utf16_lossy(&u16s)
    } else {
        String::from_utf8_lossy(bytes).into_owned()
    }
}

#[cfg(windows)]
fn try_start_via_windows_task(paths: &AppPaths, daemon_exe: &std::path::Path) -> Option<u32> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    if std::env::var_os("AGY_WP_NO_SCHTASKS").is_some() {
        return None;
    }

    let query = Command::new("schtasks.exe")
        .args(["/query", "/tn", WIN_TASK_NAME, "/xml"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    if !query.status.success() {
        return None;
    }

    let xml_lower = decode_schtasks_xml(&query.stdout).to_lowercase();
    let daemon_lower = daemon_exe.to_string_lossy().to_lowercase();
    let root_lower = paths.root.to_string_lossy().to_lowercase();
    if !xml_lower.contains(&daemon_lower) || !xml_lower.contains(&root_lower) {
        return None;
    }

    let run = Command::new("schtasks.exe")
        .args(["/run", "/tn", WIN_TASK_NAME])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    if !run.status.success() {
        return None;
    }

    for _ in 0..20 {
        thread::sleep(Duration::from_millis(150));
        if let Some(pid) = read_running_pid(paths) {
            return Some(pid);
        }
    }
    None
}

pub fn start_daemon(paths: &AppPaths, watch_themes: bool) -> Result<u32> {
    if !paths.payload_js.is_file() {
        println!("[agy-wallpaper] dist/wallpaper_payload.js missing; building payload...");
        let rep = build_payload(&BuildOptions {
            themes_path: paths.themes_json.clone(),
            engine_path: paths.engine_js.clone(),
            out_path: paths.payload_js.clone(),
        })?;
        println!(
            "[agy-wallpaper] Built {} ({:.1} KB in {} ms).",
            rep.out_path.display(),
            rep.size_bytes as f64 / 1024.0,
            rep.elapsed_ms
        );
    }

    if let Some(old_pid) = stop_daemon(paths)? {
        println!("[agy-wallpaper] Stopped previous daemon (PID {old_pid}).");
    }

    let daemon_exe = resolve_daemon_exe_for(paths);
    #[cfg(windows)]
    if !watch_themes {
        if let Some(pid) = try_start_via_windows_task(paths, &daemon_exe) {
            return Ok(pid);
        }
    }

    let root_str = paths.root.to_string_lossy().to_string();
    let is_dedicated_daemon = daemon_exe
        .file_stem()
        .and_then(|s| s.to_str())
        .map(|s| s.eq_ignore_ascii_case("agy-wallpaper-daemon"))
        .unwrap_or(false);

    let mut args: Vec<&str> = Vec::new();
    if !is_dedicated_daemon {
        args.push("daemon");
    }
    args.push("--root");
    args.push(&root_str);
    if watch_themes {
        args.push("--watch-themes");
    }

    let _spawned_pid = spawn_detached(&daemon_exe, &args, &paths.root)?;

    for _ in 0..20 {
        thread::sleep(Duration::from_millis(150));
        if let Some(pid) = read_running_pid(paths) {
            return Ok(pid);
        }
    }

    Err(format!(
        "Daemon did not write daemon.pid in time. Check {}",
        paths.log_file.display()
    )
    .into())
}

pub fn print_status(paths: &AppPaths) {
    println!("Root:        {}", paths.root.display());
    println!(
        "Payload:     {} ({})",
        paths.payload_js.display(),
        if let Ok(m) = fs::metadata(&paths.payload_js) {
            format!("{:.1} KB", m.len() as f64 / 1024.0)
        } else {
            "not built".to_string()
        }
    );

    if let Some(pid) = read_running_pid(paths) {
        let mem_str = match process_memory_stats(pid) {
            Some(ms) => match ms.private_kb {
                Some(priv_kb) => format!(
                    "WorkingSet {:.2} MB | Private {:.2} MB",
                    ms.working_set_kb as f64 / 1024.0,
                    priv_kb as f64 / 1024.0
                ),
                None => format!("RSS {:.2} MB", ms.working_set_kb as f64 / 1024.0),
            },
            None => "RAM unavailable".to_string(),
        };
        println!("Daemon:      RUNNING (PID {pid} | {mem_str})");
    } else {
        println!("Daemon:      STOPPED");
    }

    match read_port_info() {
        Some(info) => {
            let pages = fetch_targets(info.port, Duration::from_millis(1200))
                .map(filter_antigravity_pages)
                .map(|v| v.len())
                .unwrap_or(0);
            println!(
                "Antigravity: CDP port {} active ({} matching page(s)) [{}]",
                info.port,
                pages,
                info.port_file.display()
            );
        }
        None => {
            println!(
                "Antigravity: CDP port NOT found (expected at {})",
                resolve_port_file().display()
            );
        }
    }
}

fn same_path(a: &Path, b: &Path) -> bool {
    if a == b {
        return true;
    }
    match (fs::canonicalize(a), fs::canonicalize(b)) {
        (Ok(ca), Ok(cb)) => ca == cb,
        _ => false,
    }
}

fn copy_file_if_different(src: &Path, dst: &Path) -> Result<()> {
    if !src.is_file() || same_path(src, dst) {
        return Ok(());
    }
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent)?;
    }
    let mut last_err = None;
    for attempt in 0..4 {
        match fs::copy(src, dst) {
            Ok(_) => return Ok(()),
            Err(e) if attempt < 3 => {
                last_err = Some(e);
                thread::sleep(Duration::from_millis(150));
            }
            Err(e) => return Err(e.into()),
        }
    }
    Err(last_err.unwrap().into())
}

/// Copies binaries, built payloads, presets, and migrates any first-time config/media into the installed runtime directory.
pub fn stage_install_dir(source: &AppPaths, target_dir: &Path) -> Result<AppPaths> {
    fs::create_dir_all(target_dir.join("bin"))?;
    fs::create_dir_all(target_dir.join("dist"))?;
    fs::create_dir_all(target_dir.join("themes").join("user_media"))?;

    let target = AppPaths::discover(Some(target_dir));
    if same_path(&source.root, &target.root) {
        return Ok(target);
    }

    if let Ok(cur_exe) = std::env::current_exe() {
        let is_cli = cur_exe
            .file_name()
            .and_then(|s| s.to_str())
            .map(|s| s.eq_ignore_ascii_case(cli_binary_name()))
            .unwrap_or(false);
        if is_cli {
            copy_file_if_different(&cur_exe, &target.root.join("bin").join(cli_binary_name()))?;
        }
    }

    let src_daemon = resolve_daemon_exe();
    if src_daemon
        .file_name()
        .and_then(|s| s.to_str())
        .map(|s| s.eq_ignore_ascii_case(daemon_binary_name()))
        .unwrap_or(false)
    {
        copy_file_if_different(
            &src_daemon,
            &target.root.join("bin").join(daemon_binary_name()),
        )?;
    }

    copy_file_if_different(&source.payload_js, &target.payload_js)?;
    copy_file_if_different(
        &source.dist_dir.join("studio.js"),
        &target.dist_dir.join("studio.js"),
    )?;
    copy_file_if_different(&source.themes_json, &target.themes_json)?;

    // Preserve existing installed user config & media on upgrades; migrate once from source if absent.
    if !target.config_json.is_file() && source.config_json.is_file() {
        let _ = copy_file_if_different(&source.config_json, &target.config_json);
    }
    if source.user_media_dir.is_dir() {
        if let Ok(entries) = fs::read_dir(&source.user_media_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if !path.is_file() {
                    continue;
                }
                let Some(name) = path.file_name().and_then(|s| s.to_str()) else {
                    continue;
                };
                if name == ".gitkeep" {
                    continue;
                }
                let dst = target.user_media_dir.join(name);
                if !dst.exists() {
                    let _ = copy_file_if_different(&path, &dst);
                }
            }
        }
    }

    Ok(target)
}

/// Syncs freshly built dist payloads to the installed runtime dir (if installed separately) for instant hot-reload.
pub fn sync_installed_payload(source: &AppPaths) -> Option<PathBuf> {
    let install_dir = default_install_dir();
    if !is_installed_runtime(&install_dir) || same_path(&source.root, &install_dir) {
        return None;
    }
    let target = AppPaths::discover(Some(&install_dir));
    if copy_file_if_different(&source.payload_js, &target.payload_js).is_ok() {
        let _ = copy_file_if_different(
            &source.dist_dir.join("studio.js"),
            &target.dist_dir.join("studio.js"),
        );
        return Some(target.payload_js);
    }
    None
}

pub fn install(
    paths: &AppPaths,
    no_startup: bool,
    watch_themes: bool,
    in_place: bool,
) -> Result<()> {
    if paths.themes_json.is_file() && paths.engine_js.is_file() {
        println!("[install] Building dist/wallpaper_payload.js...");
        let rep = build_payload(&BuildOptions {
            themes_path: paths.themes_json.clone(),
            engine_path: paths.engine_js.clone(),
            out_path: paths.payload_js.clone(),
        })?;
        println!(
            "[install] Built {} ({:.1} KB in {} ms).",
            rep.out_path.display(),
            rep.size_bytes as f64 / 1024.0,
            rep.elapsed_ms
        );
    } else if !paths.payload_js.is_file() {
        return Err(format!("Missing payload at {}", paths.payload_js.display()).into());
    }

    let install_dir = default_install_dir();
    let use_in_place = in_place || watch_themes || same_path(&paths.root, &install_dir);

    if let Some(old_pid) = stop_daemon(paths)? {
        println!("[install] Stopped previous daemon (PID {old_pid}).");
    }

    let target_paths = if use_in_place {
        paths.clone()
    } else {
        let existing_target = AppPaths::discover(Some(&install_dir));
        if let Some(old_pid) = stop_daemon(&existing_target)? {
            println!("[install] Stopped installed daemon (PID {old_pid}).");
        }
        let staged = stage_install_dir(paths, &install_dir)?;
        println!("[install] Runtime installed to: {}", staged.root.display());
        staged
    };

    #[cfg(windows)]
    {
        install_windows(&target_paths, no_startup, watch_themes)?;
    }
    #[cfg(target_os = "macos")]
    {
        install_macos(&target_paths, no_startup, watch_themes)?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        install_linux(&target_paths, no_startup, watch_themes)?;
    }
    Ok(())
}

pub fn uninstall(paths: &AppPaths, purge: bool) -> Result<()> {
    remove_autostart(paths);

    let mut stopped_any = false;
    if let Some(pid) = stop_daemon(paths)? {
        println!("[uninstall] Stopped daemon (PID {pid}).");
        stopped_any = true;
    }

    let install_dir = default_install_dir();
    let install_paths = AppPaths::discover(Some(&install_dir));
    if !same_path(&paths.root, &install_paths.root) {
        if let Some(pid) = stop_daemon(&install_paths)? {
            println!("[uninstall] Stopped installed daemon (PID {pid}).");
            stopped_any = true;
        }
    }
    if !stopped_any {
        println!("[uninstall] No running daemon found.");
    }

    match cleanup_open_pages() {
        Ok(n) if n > 0 => println!("[uninstall] Restored default UI on {n} open page(s)."),
        Ok(_) => println!("[uninstall] No active Antigravity pages needed UI cleanup."),
        Err(e) => println!("[uninstall] Skipped live page cleanup ({e})."),
    }

    if install_dir.is_dir() {
        if purge {
            let _ = fs::remove_dir_all(&install_dir);
            println!("[uninstall] Purged installed directory: {}", install_dir.display());
        } else {
            let _ = fs::remove_dir_all(install_dir.join("bin"));
            let _ = fs::remove_dir_all(install_dir.join("dist"));
            let _ = fs::remove_file(&install_paths.pid_file);
            let _ = fs::remove_file(&install_paths.log_file);
            let _ = fs::remove_file(&install_paths.themes_json);
            println!(
                "[uninstall] Removed binaries & payloads from {} (kept wallpaper_config.json and user_media; pass --purge to delete all).",
                install_dir.display()
            );
        }
    }

    println!("[uninstall] agy-wallpaper cleanly removed.");
    Ok(())
}

#[cfg(windows)]
fn ps_single_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "''"))
}

#[cfg(windows)]
fn install_windows(paths: &AppPaths, no_startup: bool, watch_themes: bool) -> Result<()> {
    use std::process::Command;

    let daemon_exe = resolve_daemon_exe_for(paths);
    let root_str = paths.root.to_string_lossy().to_string();
    let daemon_str = daemon_exe.to_string_lossy().to_string();
    let is_dedicated = daemon_exe
        .file_stem()
        .and_then(|s| s.to_str())
        .map(|s| s.eq_ignore_ascii_case("agy-wallpaper-daemon"))
        .unwrap_or(false);

    let mut daemon_args = if is_dedicated {
        format!(r#"--root "{}""#, root_str)
    } else {
        format!(r#"daemon --root "{}""#, root_str)
    };
    if watch_themes {
        daemon_args.push_str(" --watch-themes");
    }

    let setup_persistence_block = if no_startup {
        String::new()
    } else {
        format!(
            r#"
$StartupDir = [Environment]::GetFolderPath('Startup')
$StartupLnk = Join-Path $StartupDir 'AgyWallpaperDaemon.lnk'
$TaskName = {task_q}
$TaskRegistered = $false
try {{
    $Action = New-ScheduledTaskAction -Execute {daemon_q} -Argument {args_q} -WorkingDirectory {root_q}
    $Trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
    $Settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
    Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings -Description 'Antigravity Wallpaper Rust Daemon' -Force -ErrorAction Stop | Out-Null
    Start-ScheduledTask -TaskName $TaskName -ErrorAction Stop
    $TaskRegistered = $true
    Write-Host "[install] Windows Scheduled Task registered & started: $TaskName"
}} catch {{
    Write-Host "[install] Task Scheduler unavailable ($($_.Exception.Message)); falling back to Startup shortcut."
}}

if ($TaskRegistered) {{
    if (Test-Path $StartupLnk) {{
        Remove-Item $StartupLnk -Force -ErrorAction SilentlyContinue
        Write-Host "[install] Cleaned Startup shortcut: $StartupLnk"
    }}
}} else {{
    $ExistingTask = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($ExistingTask) {{
        Write-Host "[install] Warning: Existing Scheduled Task '$TaskName' could not be updated without Administrator rights. Re-run 'install' as Administrator to replace it."
    }}
    $Sc = $WshShell.CreateShortcut($StartupLnk)
    $Sc.TargetPath = {daemon_q}
    $Sc.Arguments = {args_q}
    $Sc.WorkingDirectory = {root_q}
    $Sc.WindowStyle = 7
    $Sc.Description = 'Antigravity Wallpaper Rust Daemon'
    $Sc.Save()
    Write-Host "[install] Startup shortcut created: $StartupLnk"
}}
"#,
            task_q = ps_single_quote(WIN_TASK_NAME),
            daemon_q = ps_single_quote(&daemon_str),
            args_q = ps_single_quote(&daemon_args),
            root_q = ps_single_quote(&root_str),
        )
    };

    let ps_script = format!(
        r#"
$ErrorActionPreference = 'Stop'
$WshShell = New-Object -ComObject WScript.Shell
$SearchDirs = @(
    [Environment]::GetFolderPath('DesktopDirectory'),
    [Environment]::GetFolderPath('Programs'),
    [Environment]::GetFolderPath('Startup'),
    (Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar')
) | Where-Object {{ $_ -and (Test-Path $_) }}

foreach ($Dir in $SearchDirs) {{
    Get-ChildItem -Path $Dir -Recurse -Filter '*.lnk' -ErrorAction SilentlyContinue | ForEach-Object {{
        try {{
            $Sc = $WshShell.CreateShortcut($_.FullName)
            if ($Sc.TargetPath -and ($Sc.TargetPath -imatch '\\Antigravity\.exe$')) {{
                if ($Sc.Arguments -notmatch '--remote-debugging-port') {{
                    $Sc.Arguments = ("$($Sc.Arguments) --remote-debugging-port=0").Trim()
                    $Sc.Save()
                    Write-Host "[install] Patched CDP flag on shortcut: $($_.FullName)"
                }}
            }}
        }} catch {{}}
    }}
}}
{setup_persistence_block}
"#
    );

    let output = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            &ps_script,
        ])
        .output()?;

    let stdout = String::from_utf8_lossy(&output.stdout);
    if !stdout.trim().is_empty() {
        print!("{stdout}");
    }
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("Windows shortcut/service setup failed: {stderr}").into());
    }

    let mut running_pid = None;
    if !no_startup {
        for _ in 0..12 {
            if let Some(pid) = read_running_pid(paths) {
                running_pid = Some(pid);
                break;
            }
            thread::sleep(Duration::from_millis(150));
        }
    }
    let pid = match running_pid {
        Some(p) => p,
        None => start_daemon(paths, watch_themes)?,
    };

    let mem_note = process_memory_stats(pid)
        .map(|m| format!(" (~{:.2} MB RAM)", m.working_set_kb as f64 / 1024.0))
        .unwrap_or_default();
    println!("[install] Rust daemon running silently (PID {pid}){mem_note}.");

    if read_port_info().is_none() {
        println!(
            "[install] Note: DevToolsActivePort not found yet. Quit Antigravity completely (System Tray -> Quit) and reopen from Start Menu."
        );
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn install_macos(paths: &AppPaths, no_startup: bool, watch_themes: bool) -> Result<()> {
    use std::process::Command;
    if no_startup {
        let pid = start_daemon(paths, watch_themes)?;
        println!("[install] Rust daemon running (PID {pid}).");
        return Ok(());
    }
    let daemon_exe = resolve_daemon_exe_for(paths);
    let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());
    let plist_dir = Path::new(&home).join("Library").join("LaunchAgents");
    fs::create_dir_all(&plist_dir)?;
    let plist_path = plist_dir.join(format!("{SERVICE_LABEL}.plist"));

    let extra_arg = if watch_themes {
        "        <string>--watch-themes</string>\n"
    } else {
        ""
    };
    let plist = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>{SERVICE_LABEL}</string>
    <key>ProgramArguments</key>
    <array>
        <string>{}</string>
        <string>--root</string>
        <string>{}</string>
{extra_arg}    </array>
    <key>WorkingDirectory</key>
    <string>{}</string>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>StandardOutPath</key>
    <string>{}</string>
    <key>StandardErrorPath</key>
    <string>{}</string>
</dict>
</plist>
"#,
        daemon_exe.display(),
        paths.root.display(),
        paths.root.display(),
        paths.log_file.display(),
        paths.log_file.display(),
    );
    fs::write(&plist_path, plist)?;

    let _ = Command::new("launchctl")
        .args(["unload", &plist_path.to_string_lossy()])
        .output();
    let _ = Command::new("launchctl")
        .args(["load", "-w", &plist_path.to_string_lossy()])
        .output();
    println!("[install] LaunchAgent installed: {}", plist_path.display());
    Ok(())
}

#[cfg(all(unix, not(target_os = "macos")))]
fn install_linux(paths: &AppPaths, no_startup: bool, watch_themes: bool) -> Result<()> {
    use std::process::Command;
    if no_startup {
        let pid = start_daemon(paths, watch_themes)?;
        println!("[install] Rust daemon running (PID {pid}).");
        return Ok(());
    }
    let daemon_exe = resolve_daemon_exe_for(paths);
    let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());
    let unit_dir = Path::new(&home).join(".config/systemd/user");
    fs::create_dir_all(&unit_dir)?;
    let unit_path = unit_dir.join(SYSTEMD_UNIT);

    let extra = if watch_themes { " --watch-themes" } else { "" };
    let unit = format!(
        "[Unit]\nDescription=Antigravity Wallpaper Rust Daemon\nAfter=default.target\n\n[Service]\nType=simple\nWorkingDirectory={}\nExecStart={} --root \"{}\"{extra}\nRestart=always\nRestartSec=3\n\n[Install]\nWantedBy=default.target\n",
        paths.root.display(),
        daemon_exe.display(),
        paths.root.display(),
    );
    fs::write(&unit_path, unit)?;

    let _ = Command::new("systemctl")
        .args(["--user", "daemon-reload"])
        .output();
    let status = Command::new("systemctl")
        .args(["--user", "enable", "--now", SYSTEMD_UNIT])
        .output();
    if status.map(|o| o.status.success()).unwrap_or(false) {
        println!("[install] systemd user service enabled & started: {SYSTEMD_UNIT}");
    } else {
        let pid = start_daemon(paths, watch_themes)?;
        println!("[install] systemd --user unavailable; started detached daemon (PID {pid}).");
    }
    Ok(())
}

fn remove_autostart(_paths: &AppPaths) {
    #[cfg(windows)]
    {
        use std::process::Command;
        let ps = format!(
            "$ErrorActionPreference = 'SilentlyContinue'; \
             if (Get-ScheduledTask -TaskName {t} -ErrorAction SilentlyContinue) {{ Stop-ScheduledTask -TaskName {t} -ErrorAction SilentlyContinue; Unregister-ScheduledTask -TaskName {t} -Confirm:$false -ErrorAction SilentlyContinue; Write-Host '[uninstall] Removed Windows Scheduled Task: {name}' }}; \
             $p = Join-Path ([Environment]::GetFolderPath('Startup')) 'AgyWallpaperDaemon.lnk'; \
             if (Test-Path $p) {{ Remove-Item $p -Force; Write-Host \"[uninstall] Removed Startup shortcut: $p\" }}",
            t = ps_single_quote(WIN_TASK_NAME),
            name = WIN_TASK_NAME,
        );
        if let Ok(out) = Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                &ps,
            ])
            .output()
        {
            let text = String::from_utf8_lossy(&out.stdout);
            if !text.trim().is_empty() {
                print!("{text}");
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());
        let plist = Path::new(&home)
            .join("Library/LaunchAgents")
            .join(format!("{SERVICE_LABEL}.plist"));
        if plist.is_file() {
            let _ = std::process::Command::new("launchctl")
                .args(["unload", &plist.to_string_lossy()])
                .output();
            let _ = fs::remove_file(&plist);
            println!("[uninstall] Removed LaunchAgent: {}", plist.display());
        }
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());
        let unit = Path::new(&home)
            .join(".config/systemd/user")
            .join(SYSTEMD_UNIT);
        if unit.is_file() {
            let _ = std::process::Command::new("systemctl")
                .args(["--user", "disable", "--now", SYSTEMD_UNIT])
                .output();
            let _ = fs::remove_file(&unit);
            let _ = std::process::Command::new("systemctl")
                .args(["--user", "daemon-reload"])
                .output();
            println!("[uninstall] Removed systemd user service: {}", unit.display());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn stage_install_dir_copies_payloads_and_preserves_existing_config() {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let base = std::env::temp_dir().join(format!("agy_wp_stage_test_{nanos}"));
        let src_dir = base.join("src_repo");
        let dst_dir = base.join("installed");
        fs::create_dir_all(src_dir.join("dist")).unwrap();
        fs::create_dir_all(src_dir.join("themes").join("user_media")).unwrap();

        fs::write(src_dir.join("dist").join("wallpaper_payload.js"), "// payload").unwrap();
        fs::write(src_dir.join("dist").join("studio.js"), "// studio").unwrap();
        fs::write(src_dir.join("themes").join("themes.json"), "{}").unwrap();
        fs::write(src_dir.join("wallpaper_config.json"), r#"{"themeName":"Source"}"#).unwrap();
        fs::write(src_dir.join("themes").join("user_media").join("pic.webp"), b"img").unwrap();
        fs::write(src_dir.join("themes").join("user_media").join(".gitkeep"), b"").unwrap();

        let src_paths = AppPaths::discover(Some(&src_dir));
        let staged = stage_install_dir(&src_paths, &dst_dir).unwrap();
        assert!(staged.payload_js.is_file());
        assert!(staged.dist_dir.join("studio.js").is_file());
        assert!(staged.themes_json.is_file());
        assert!(staged.user_media_dir.join("pic.webp").is_file());
        assert!(!staged.user_media_dir.join(".gitkeep").exists());
        assert_eq!(
            fs::read_to_string(&staged.config_json).unwrap(),
            r#"{"themeName":"Source"}"#
        );

        // Upgrade must preserve existing installed config
        fs::write(&staged.config_json, r#"{"themeName":"InstalledCustom"}"#).unwrap();
        let _ = stage_install_dir(&src_paths, &dst_dir).unwrap();
        assert_eq!(
            fs::read_to_string(&staged.config_json).unwrap(),
            r#"{"themeName":"InstalledCustom"}"#
        );

        let _ = fs::remove_dir_all(&base);
    }
}
