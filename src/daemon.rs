use crate::builder::{build_payload, BuildOptions};
use crate::cdp::{connect_ws, fetch_targets, filter_antigravity_pages, CdpTarget};
use crate::config::{append_log, read_config, save_config_merge};
use crate::md5::Md5;
use crate::media::{scan_user_media, strip_existing_user_media_audio, Md5Cache, MediaServer};
use crate::paths::{read_port_info, resolve_port_file, AppPaths};
use crate::sys::{
    is_antigravity_occluded, is_pid_alive, register_shutdown_flag, trim_working_set,
    wait_occlusion_event, OcclusionWatcher,
};
use crate::ws::{WsClient, WsEvent};
use crate::Result;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::env;
use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, Sender, TryRecvError};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const DEFAULT_MEDIA_PORT: u16 = 47829;
static SHUTDOWN: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone)]
pub struct DaemonOptions {
    pub paths: AppPaths,
    pub echo_stdout: bool,
    pub watch_themes: bool,
}

enum SessionCmd {
    Reinject,
    SyncConfig(String),
    SetOccluded(bool),
    Close,
}

type SessionMap = Arc<Mutex<HashMap<String, Sender<SessionCmd>>>>;

struct PidGuard {
    pid_file: std::path::PathBuf,
    pid: u32,
}

impl Drop for PidGuard {
    fn drop(&mut self) {
        if let Ok(raw) = fs::read_to_string(&self.pid_file) {
            if raw.trim().parse::<u32>().ok() == Some(self.pid) {
                let _ = fs::remove_file(&self.pid_file);
            }
        }
    }
}

#[cfg(windows)]
fn fill_os_random(buf: &mut [u8]) -> bool {
    #[link(name = "bcrypt")]
    extern "system" {
        fn BCryptGenRandom(
            h_algorithm: *mut core::ffi::c_void,
            pb_buffer: *mut u8,
            cb_buffer: u32,
            dw_flags: u32,
        ) -> i32;
    }
    const BCRYPT_USE_SYSTEM_PREFERRED_RNG: u32 = 0x0000_0002;
    unsafe {
        BCryptGenRandom(
            core::ptr::null_mut(),
            buf.as_mut_ptr(),
            buf.len() as u32,
            BCRYPT_USE_SYSTEM_PREFERRED_RNG,
        ) == 0
    }
}

#[cfg(unix)]
fn fill_os_random(buf: &mut [u8]) -> bool {
    use std::io::Read;
    fs::File::open("/dev/urandom")
        .and_then(|mut f| f.read_exact(buf))
        .is_ok()
}

/// Generates a 128-bit session token (32 hex chars) via the OS CSPRNG.
pub fn generate_session_token() -> String {
    let mut bytes = [0u8; 16];
    if fill_os_random(&mut bytes) {
        const HEX: &[u8; 16] = b"0123456789abcdef";
        let mut out = String::with_capacity(32);
        for &b in &bytes {
            out.push(HEX[(b >> 4) as usize] as char);
            out.push(HEX[(b & 0x0f) as usize] as char);
        }
        return out;
    }
    let mut hasher = Md5::new();
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    hasher.update(&nanos.to_le_bytes());
    hasher.update(&std::process::id().to_le_bytes());
    hasher.update(&(&bytes as *const _ as usize).to_le_bytes());
    hasher.finalize_hex()
}

fn acquire_pid_lock(paths: &AppPaths, echo_stdout: bool) -> Result<Option<PidGuard>> {
    let my_pid = std::process::id();
    if let Ok(raw) = fs::read_to_string(&paths.pid_file) {
        if let Ok(existing_pid) = raw.trim().parse::<u32>() {
            if existing_pid != 0 && existing_pid != my_pid && is_pid_alive(existing_pid) {
                append_log(
                    &paths.log_file,
                    &format!(
                        "Another daemon instance is already running (PID {existing_pid}). Exiting."
                    ),
                    echo_stdout,
                );
                return Ok(None);
            }
        }
    }
    fs::write(&paths.pid_file, my_pid.to_string())?;
    Ok(Some(PidGuard {
        pid_file: paths.pid_file.clone(),
        pid: my_pid,
    }))
}

fn file_stamp(path: &Path) -> Option<(SystemTime, u64)> {
    let meta = fs::metadata(path).ok()?;
    let modified = meta.modified().ok()?;
    Some((modified, meta.len()))
}

fn preferred_media_port() -> u16 {
    env::var("AGY_WP_MEDIA_PORT")
        .ok()
        .and_then(|v| v.trim().parse::<u16>().ok())
        .unwrap_or(DEFAULT_MEDIA_PORT)
}

/// Reads config, user media inventory, and dist/wallpaper_payload.js on-demand so payloads are never held in idle RAM.
fn build_injected_source(
    paths: &AppPaths,
    md5_cache: &Md5Cache,
    media_port: u16,
    session_token: &str,
    missing_logged: &AtomicBool,
    echo_stdout: bool,
) -> Option<String> {
    if !paths.payload_js.is_file() {
        if !missing_logged.swap(true, Ordering::Relaxed) {
            append_log(
                &paths.log_file,
                &format!(
                    "Payload not built yet ({}). Run: agy-wallpaper build",
                    paths.payload_js.display()
                ),
                echo_stdout,
            );
        }
        return None;
    }
    missing_logged.store(false, Ordering::Relaxed);

    let cfg = read_config(&paths.config_json);
    let cfg_json = serde_json::to_string(&Value::Object(cfg)).unwrap_or_else(|_| "{}".into());
    let media_val = scan_user_media(paths, md5_cache);
    let media_json =
        serde_json::to_string(&media_val).unwrap_or_else(|_| r#"{"images":[],"videos":[]}"#.into());
    let media_base = if media_port > 0 {
        format!("http://127.0.0.1:{media_port}")
    } else {
        String::new()
    };
    let media_base_json = serde_json::to_string(&media_base).unwrap_or_else(|_| r#""""#.into());
    let token_json = serde_json::to_string(session_token).unwrap_or_else(|_| r#""""#.into());

    let payload_code = match fs::read_to_string(&paths.payload_js) {
        Ok(s) => s,
        Err(e) => {
            append_log(
                &paths.log_file,
                &format!("Failed reading payload: {e}"),
                echo_stdout,
            );
            return None;
        }
    };

    let mut out = String::with_capacity(
        media_base_json.len()
            + token_json.len()
            + cfg_json.len()
            + media_json.len()
            + payload_code.len()
            + 160,
    );
    out.push_str("window.__AGY_WP_MEDIA_URL__ = ");
    out.push_str(&media_base_json);
    out.push_str(";\nwindow.__AGY_WP_TOKEN__ = ");
    out.push_str(&token_json);
    out.push_str(";\nwindow.__AGY_WP_INITIAL_CONFIG__ = ");
    out.push_str(&cfg_json);
    out.push_str(";\nwindow.__AGY_WP_USER_MEDIA__ = ");
    out.push_str(&media_json);
    out.push_str(";\n");
    out.push_str(&payload_code);
    Some(out)
}

#[allow(clippy::too_many_arguments)]
fn spawn_session(
    target: CdpTarget,
    paths: Arc<AppPaths>,
    md5_cache: Md5Cache,
    media_port: u16,
    session_token: Arc<String>,
    sessions: SessionMap,
    missing_logged: Arc<AtomicBool>,
    echo_stdout: bool,
) {
    let (tx, rx) = mpsc::channel::<SessionCmd>();
    let target_id = target.id.clone();

    {
        let mut map = sessions.lock().unwrap();
        if map.contains_key(&target_id) {
            return;
        }
        map.insert(target_id.clone(), tx);
    }

    let thread_name = format!("cdp-{}", &target_id[..target_id.len().min(8)]);
    let builder = thread::Builder::new()
        .name(thread_name)
        .stack_size(256 * 1024);

    let sessions_cleanup = Arc::clone(&sessions);
    let id_cleanup = target_id.clone();
    let res = builder.spawn(move || {
        run_session_loop(
            target,
            rx,
            &paths,
            &md5_cache,
            media_port,
            &session_token,
            &sessions,
            &missing_logged,
            echo_stdout,
        );
        sessions.lock().unwrap().remove(&target_id);
        trim_working_set();
    });

    if res.is_err() {
        sessions_cleanup.lock().unwrap().remove(&id_cleanup);
    }
}

#[allow(clippy::too_many_arguments)]
fn run_session_loop(
    target: CdpTarget,
    rx: Receiver<SessionCmd>,
    paths: &AppPaths,
    md5_cache: &Md5Cache,
    media_port: u16,
    session_token: &str,
    sessions: &SessionMap,
    missing_logged: &AtomicBool,
    echo_stdout: bool,
) {
    let mut ws = match connect_ws(&target.web_socket_debugger_url, Duration::from_millis(500)) {
        Ok(ws) => ws,
        Err(e) => {
            append_log(
                &paths.log_file,
                &format!("Attach error for {}: {e}", target.id),
                echo_stdout,
            );
            return;
        }
    };

    let mut next_id: u64 = 1;
    let mut doc_script_id: Option<String> = None;
    let mut pending_doc_script_call_id: Option<u64> = None;

    let send_cdp = |ws: &mut WsClient,
                    next_id: &mut u64,
                    method: &str,
                    params: Value|
     -> Result<u64> {
        let id = *next_id;
        *next_id += 1;
        let msg = json!({ "id": id, "method": method, "params": params }).to_string();
        ws.send_text(&msg)?;
        Ok(id)
    };

    let inject_full = |ws: &mut WsClient,
                       next_id: &mut u64,
                       doc_script_id: &mut Option<String>,
                       pending_doc_script_call_id: &mut Option<u64>|
     -> Result<()> {
        let Some(src) = build_injected_source(
            paths,
            md5_cache,
            media_port,
            session_token,
            missing_logged,
            echo_stdout,
        ) else {
            return Ok(());
        };
        if let Some(old_id) = doc_script_id.take() {
            let _ = send_cdp(
                ws,
                next_id,
                "Page.removeScriptToEvaluateOnNewDocument",
                json!({ "identifier": old_id }),
            );
        }
        let reg_id = send_cdp(
            ws,
            next_id,
            "Page.addScriptToEvaluateOnNewDocument",
            json!({ "source": &src }),
        )?;
        *pending_doc_script_call_id = Some(reg_id);

        send_cdp(
            ws,
            next_id,
            "Runtime.evaluate",
            json!({ "expression": &src, "awaitPromise": false }),
        )?;
        drop(src);
        trim_working_set();
        Ok(())
    };

    if send_cdp(&mut ws, &mut next_id, "Page.enable", json!({})).is_err() {
        return;
    }
    let _ = send_cdp(
        &mut ws,
        &mut next_id,
        "Page.setBypassCSP",
        json!({ "enabled": true }),
    );
    let _ = send_cdp(
        &mut ws,
        &mut next_id,
        "Runtime.addBinding",
        json!({ "name": "agyWpSaveConfig" }),
    );
    if let Err(e) = inject_full(
        &mut ws,
        &mut next_id,
        &mut doc_script_id,
        &mut pending_doc_script_call_id,
    ) {
        append_log(
            &paths.log_file,
            &format!("Initial inject error for {}: {e}", target.id),
            echo_stdout,
        );
        return;
    }

    append_log(
        &paths.log_file,
        &format!("Attached target {} ({})", target.id, target.url),
        echo_stdout,
    );

    while !SHUTDOWN.load(Ordering::Relaxed) {
        loop {
            match rx.try_recv() {
                Ok(SessionCmd::Reinject) => {
                    if inject_full(
                        &mut ws,
                        &mut next_id,
                        &mut doc_script_id,
                        &mut pending_doc_script_call_id,
                    )
                    .is_err()
                    {
                        return;
                    }
                }
                Ok(SessionCmd::SyncConfig(cfg_json)) => {
                    let expr = format!(
                        "window.__AGY_WP_INITIAL_CONFIG__ = {cfg_json}; if (window.__agyWpApplyConfig) {{ window.__agyWpApplyConfig({cfg_json}, {{ skipSave: true }}); }}"
                    );
                    if send_cdp(
                        &mut ws,
                        &mut next_id,
                        "Runtime.evaluate",
                        json!({ "expression": expr, "awaitPromise": false }),
                    )
                    .is_err()
                    {
                        return;
                    }
                }
                Ok(SessionCmd::SetOccluded(occluded)) => {
                    let flag = if occluded { "true" } else { "false" };
                    let expr = format!(
                        "window.__AGY_WP_OCCLUDED__ = {flag}; if (window.__agyWpSetOccluded) {{ window.__agyWpSetOccluded({flag}); }}"
                    );
                    if send_cdp(
                        &mut ws,
                        &mut next_id,
                        "Runtime.evaluate",
                        json!({ "expression": expr, "awaitPromise": false }),
                    )
                    .is_err()
                    {
                        return;
                    }
                }
                Ok(SessionCmd::Close) | Err(TryRecvError::Disconnected) => {
                    ws.close();
                    return;
                }
                Err(TryRecvError::Empty) => break,
            }
        }

        match ws.read_event() {
            Ok(WsEvent::Text(txt)) => {
                let Ok(msg) = serde_json::from_str::<Value>(&txt) else {
                    continue;
                };

                if let Some(id) = msg.get("id").and_then(Value::as_u64) {
                    if pending_doc_script_call_id == Some(id) {
                        pending_doc_script_call_id = None;
                        if let Some(ident) = msg.pointer("/result/identifier").and_then(Value::as_str)
                        {
                            doc_script_id = Some(ident.to_string());
                        }
                        trim_working_set();
                    }
                    continue;
                }

                let method = msg.get("method").and_then(Value::as_str).unwrap_or("");
                if method == "Runtime.bindingCalled"
                    && msg.pointer("/params/name").and_then(Value::as_str)
                        == Some("agyWpSaveConfig")
                {
                    let raw_payload = msg
                        .pointer("/params/payload")
                        .and_then(Value::as_str)
                        .unwrap_or("{}");
                    match serde_json::from_str::<Value>(raw_payload) {
                        Ok(Value::Object(incoming)) => {
                            match save_config_merge(&paths.config_json, &incoming) {
                                Ok(merged) => {
                                    if let Ok(cfg_json) =
                                        serde_json::to_string(&Value::Object(merged))
                                    {
                                        let map = sessions.lock().unwrap();
                                        for (other_id, other_tx) in map.iter() {
                                            if other_id != &target.id {
                                                let _ = other_tx
                                                    .send(SessionCmd::SyncConfig(cfg_json.clone()));
                                            }
                                        }
                                    }
                                    trim_working_set();
                                }
                                Err(e) => append_log(
                                    &paths.log_file,
                                    &format!("Failed saving wallpaper_config.json: {e}"),
                                    echo_stdout,
                                ),
                            }
                        }
                        Ok(_) => {}
                        Err(e) => append_log(
                            &paths.log_file,
                            &format!("Config binding JSON error: {e}"),
                            echo_stdout,
                        ),
                    }
                } else if method == "Page.frameNavigated" {
                    let is_top_frame = msg.pointer("/params/frame").is_some()
                        && msg
                            .pointer("/params/frame/parentId")
                            .map(Value::is_null)
                            .unwrap_or(true);
                    if is_top_frame
                        && inject_full(
                            &mut ws,
                            &mut next_id,
                            &mut doc_script_id,
                            &mut pending_doc_script_call_id,
                        )
                        .is_err()
                    {
                        return;
                    }
                }
            }
            Ok(WsEvent::Ping(data)) => {
                if ws.send_pong(&data).is_err() {
                    return;
                }
            }
            Ok(WsEvent::Close) => return,
            Ok(WsEvent::Timeout | WsEvent::Binary(_) | WsEvent::Pong(_)) => continue,
            Err(_) => return,
        }
    }

    ws.close();
}

fn close_all_sessions(sessions: &SessionMap) {
    let mut map = sessions.lock().unwrap();
    for (_id, tx) in map.drain() {
        let _ = tx.send(SessionCmd::Close);
    }
}

pub fn run(opts: DaemonOptions) -> Result<()> {
    SHUTDOWN.store(false, Ordering::SeqCst);
    register_shutdown_flag(&SHUTDOWN);

    let Some(_pid_guard) = acquire_pid_lock(&opts.paths, opts.echo_stdout)? else {
        return Ok(());
    };

    let paths = Arc::new(opts.paths);
    let md5_cache: Md5Cache = Arc::new(Mutex::new(HashMap::new()));
    let session_token = Arc::new(generate_session_token());
    let stripped_audio_count = strip_existing_user_media_audio(&paths.user_media_dir);
    if stripped_audio_count > 0 {
        append_log(
            &paths.log_file,
            &format!("Stripped audio tracks from {stripped_audio_count} existing video wallpaper(s)."),
            opts.echo_stdout,
        );
    }

    let mut media_srv = MediaServer::start(
        Arc::clone(&paths),
        Arc::clone(&md5_cache),
        preferred_media_port(),
        (*session_token).clone(),
    )?;
    let media_port = media_srv.port();

    let sessions: SessionMap = Arc::new(Mutex::new(HashMap::new()));
    let missing_logged = Arc::new(AtomicBool::new(false));

    append_log(
        &paths.log_file,
        &format!(
            "Rust wallpaper daemon started (PID {}, os={}, mediaPort={}, portFile={}, watchThemes={}).",
            std::process::id(),
            std::env::consts::OS,
            media_port,
            resolve_port_file().display(),
            opts.watch_themes
        ),
        opts.echo_stdout,
    );

    let mut last_port: Option<u16> = None;
    let mut last_payload_stamp = file_stamp(&paths.payload_js);
    let mut last_themes_stamp = file_stamp(&paths.themes_json);
    let mut last_engine_stamp = file_stamp(&paths.engine_js);
    let engine_dir = paths
        .engine_js
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .to_path_buf();
    let mut last_studio_stamp = file_stamp(&engine_dir.join("studio.js"));
    let mut last_scan = Instant::now() - Duration::from_secs(10);
    let mut last_occ_check = Instant::now() - Duration::from_secs(10);
    let mut occ_dirty = true;
    let mut last_occluded = false;
    let mut occ_true_since: Option<Instant> = None;
    let mut occ_watcher = OcclusionWatcher::start();

    trim_working_set();

    while !SHUTDOWN.load(Ordering::Relaxed) {
        if opts.watch_themes {
            let cur_themes = file_stamp(&paths.themes_json);
            let cur_engine = file_stamp(&paths.engine_js);
            let cur_studio = file_stamp(&engine_dir.join("studio.js"));
            if cur_themes != last_themes_stamp
                || cur_engine != last_engine_stamp
                || cur_studio != last_studio_stamp
            {
                last_themes_stamp = cur_themes;
                last_engine_stamp = cur_engine;
                last_studio_stamp = cur_studio;
                thread::sleep(Duration::from_millis(120));
                let build_opts = BuildOptions {
                    themes_path: paths.themes_json.clone(),
                    engine_path: paths.engine_js.clone(),
                    out_path: paths.payload_js.clone(),
                };
                match build_payload(&build_opts) {
                    Ok(rep) => append_log(
                        &paths.log_file,
                        &format!(
                            "Auto-rebuilt {} ({:.1} KB in {} ms).",
                            rep.out_path.display(),
                            rep.size_bytes as f64 / 1024.0,
                            rep.elapsed_ms
                        ),
                        opts.echo_stdout,
                    ),
                    Err(e) => append_log(
                        &paths.log_file,
                        &format!("Auto-rebuild failed: {e}"),
                        opts.echo_stdout,
                    ),
                }
            }
        }

        let cur_payload_stamp = file_stamp(&paths.payload_js);
        if cur_payload_stamp != last_payload_stamp {
            last_payload_stamp = cur_payload_stamp;
            if cur_payload_stamp.is_some() {
                append_log(
                    &paths.log_file,
                    "Detected dist/wallpaper_payload.js update; hot-reloading attached pages.",
                    opts.echo_stdout,
                );
                let map = sessions.lock().unwrap();
                for tx in map.values() {
                    let _ = tx.send(SessionCmd::Reinject);
                }
            }
        }

        let has_sessions = !sessions.lock().unwrap().is_empty();
        let scan_interval_ms = if has_sessions { 5000 } else { 1500 };
        if last_scan.elapsed() >= Duration::from_millis(scan_interval_ms) {
            last_scan = Instant::now();
            if let Some(info) = read_port_info() {
                if last_port.is_some() && last_port != Some(info.port) {
                    close_all_sessions(&sessions);
                }
                last_port = Some(info.port);

                if let Ok(targets) = fetch_targets(info.port, Duration::from_millis(1800)) {
                    let pages = filter_antigravity_pages(targets);
                    let live_ids: HashSet<String> = pages.iter().map(|p| p.id.clone()).collect();
                    let mut sessions_changed = false;

                    {
                        let mut map = sessions.lock().unwrap();
                        let stale_ids: Vec<String> = map
                            .keys()
                            .filter(|id| !live_ids.contains(*id))
                            .cloned()
                            .collect();
                        for id in stale_ids {
                            if let Some(tx) = map.remove(&id) {
                                let _ = tx.send(SessionCmd::Close);
                                sessions_changed = true;
                            }
                        }
                    }

                    for page in pages {
                        let already_tracked = sessions.lock().unwrap().contains_key(&page.id);
                        if !already_tracked {
                            sessions_changed = true;
                        }
                        spawn_session(
                            page,
                            Arc::clone(&paths),
                            Arc::clone(&md5_cache),
                            media_port,
                            Arc::clone(&session_token),
                            Arc::clone(&sessions),
                            Arc::clone(&missing_logged),
                            opts.echo_stdout,
                        );
                    }
                    if sessions_changed {
                        trim_working_set();
                    }
                }
            } else if last_port.is_some() {
                close_all_sessions(&sessions);
                last_port = None;
                last_occluded = false;
                trim_working_set();
            }
        }

        let has_active_sessions = !sessions.lock().unwrap().is_empty();
        if has_active_sessions {
            let pending_debounce = occ_true_since.is_some() && !last_occluded;
            if occ_dirty || pending_debounce || last_occ_check.elapsed() >= Duration::from_secs(5) {
                occ_dirty = false;
                last_occ_check = Instant::now();
                let occluded = is_antigravity_occluded();
                if occluded {
                    let since = *occ_true_since.get_or_insert_with(Instant::now);
                    if !last_occluded && since.elapsed() >= Duration::from_millis(250) {
                        last_occluded = true;
                        let map = sessions.lock().unwrap();
                        for tx in map.values() {
                            let _ = tx.send(SessionCmd::SetOccluded(true));
                        }
                        trim_working_set();
                    }
                } else {
                    occ_true_since = None;
                    if last_occluded {
                        last_occluded = false;
                        let map = sessions.lock().unwrap();
                        for tx in map.values() {
                            let _ = tx.send(SessionCmd::SetOccluded(false));
                        }
                        trim_working_set();
                    }
                }
            }
        } else {
            last_occluded = false;
            occ_true_since = None;
        }

        let wait_ms = if occ_true_since.is_some() && !last_occluded {
            120
        } else if opts.watch_themes {
            250
        } else {
            1500
        };
        if wait_occlusion_event(Duration::from_millis(wait_ms)) {
            occ_dirty = true;
        }
    }

    append_log(
        &paths.log_file,
        "Shutting down Rust daemon.",
        opts.echo_stdout,
    );
    occ_watcher.stop();
    close_all_sessions(&sessions);
    media_srv.stop();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_unique_128bit_hex_tokens() {
        let t1 = generate_session_token();
        let t2 = generate_session_token();
        assert_eq!(t1.len(), 32);
        assert_eq!(t2.len(), 32);
        assert!(t1.bytes().all(|b| b.is_ascii_hexdigit()));
        assert_ne!(t1, t2);
    }
}
