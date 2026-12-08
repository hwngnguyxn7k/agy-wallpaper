//! Pure-Rust Local HTTP Media Server for agy-wallpaper.
//! Serves `/user_media/*` and `/engine/studio.js` with 64 KiB streaming + HTTP `Range` (206),
//! plus `/user_media_list`, authenticated `/upload` (64 KiB streaming MD5 dedup), and `/delete_media`.

use crate::config::{read_config, save_config_merge};
use crate::md5::{md5_file_streaming, Md5};
use crate::paths::AppPaths;
use crate::sys::trim_working_set;
use crate::Result;
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const MAX_UPLOAD_BYTES: u64 = 150 * 1024 * 1024;
const MAX_JSON_BODY: usize = 64 * 1024;
const STREAM_CHUNK: usize = 64 * 1024;

const MAX_MOOV_BYTES: usize = 8 * 1024 * 1024;

#[derive(Debug, Clone, Copy)]
struct Mp4BoxSlice {
    box_type: [u8; 4],
    start: usize,
    hdr_len: usize,
    end: usize,
}

fn parse_mp4_boxes_slice(buf: &[u8]) -> Vec<Mp4BoxSlice> {
    let mut out = Vec::new();
    let mut pos = 0usize;
    let total = buf.len();
    while pos + 8 <= total {
        let size32 = u32::from_be_bytes([buf[pos], buf[pos + 1], buf[pos + 2], buf[pos + 3]]);
        let box_type = [buf[pos + 4], buf[pos + 5], buf[pos + 6], buf[pos + 7]];
        let (size, hdr_len) = if size32 == 1 {
            if pos + 16 > total {
                break;
            }
            let sz = u64::from_be_bytes([
                buf[pos + 8],
                buf[pos + 9],
                buf[pos + 10],
                buf[pos + 11],
                buf[pos + 12],
                buf[pos + 13],
                buf[pos + 14],
                buf[pos + 15],
            ]) as usize;
            (sz, 16usize)
        } else if size32 == 0 {
            (total - pos, 8usize)
        } else {
            (size32 as usize, 8usize)
        };
        if size < hdr_len || pos.saturating_add(size) > total {
            break;
        }
        out.push(Mp4BoxSlice {
            box_type,
            start: pos,
            hdr_len,
            end: pos + size,
        });
        pos += size;
    }
    out
}

fn trak_handler_type(trak_data: &[u8]) -> Option<[u8; 4]> {
    for child in parse_mp4_boxes_slice(trak_data) {
        if &child.box_type != b"mdia" {
            continue;
        }
        let mdia_data = &trak_data[child.start + child.hdr_len..child.end];
        for mchild in parse_mp4_boxes_slice(mdia_data) {
            if &mchild.box_type == b"hdlr" {
                let dstart = mchild.start + mchild.hdr_len;
                if dstart + 12 <= mchild.end {
                    return Some([
                        mdia_data[dstart + 8],
                        mdia_data[dstart + 9],
                        mdia_data[dstart + 10],
                        mdia_data[dstart + 11],
                    ]);
                }
            }
        }
    }
    None
}

/// Losslessly strips audio (`soun`) tracks from an ISO-BMFF MP4/MOV file in-place by
/// replacing each `soun` `trak` inside `moov` with an equal-sized `free` box.
/// Because total `moov` size never changes, all `stco`/`co64` video chunk offsets remain exact.
/// Returns `Ok(true)` if at least one audio track was stripped.
pub fn strip_mp4_audio_tracks(path: &Path) -> Result<bool> {
    let mut file = OpenOptions::new().read(true).write(true).open(path)?;
    let file_len = file.metadata()?.len();
    if file_len < 16 {
        return Ok(false);
    }

    let mut pos = 0u64;
    let mut saw_ftyp = false;
    let mut moov_loc: Option<(u64, usize)> = None;
    let mut hdr = [0u8; 16];

    while pos + 8 <= file_len {
        file.seek(SeekFrom::Start(pos))?;
        let to_read = (file_len - pos).min(16) as usize;
        file.read_exact(&mut hdr[..to_read])?;
        let size32 = u32::from_be_bytes([hdr[0], hdr[1], hdr[2], hdr[3]]);
        let box_type = [hdr[4], hdr[5], hdr[6], hdr[7]];
        let (size, hdr_len) = if size32 == 1 {
            if to_read < 16 {
                break;
            }
            (
                u64::from_be_bytes([
                    hdr[8], hdr[9], hdr[10], hdr[11], hdr[12], hdr[13], hdr[14], hdr[15],
                ]),
                16u64,
            )
        } else if size32 == 0 {
            (file_len - pos, 8u64)
        } else {
            (size32 as u64, 8u64)
        };
        if size < hdr_len || pos.saturating_add(size) > file_len {
            break;
        }
        if &box_type == b"ftyp" {
            saw_ftyp = true;
        } else if &box_type == b"moov" {
            let payload_len = (size - hdr_len) as usize;
            if payload_len <= MAX_MOOV_BYTES {
                moov_loc = Some((pos + hdr_len, payload_len));
            }
            break;
        }
        pos += size;
    }

    let Some((moov_data_pos, moov_len)) = moov_loc else {
        return Ok(false);
    };
    if !saw_ftyp || moov_len < 8 {
        return Ok(false);
    }

    let mut moov = vec![0u8; moov_len];
    file.seek(SeekFrom::Start(moov_data_pos))?;
    file.read_exact(&mut moov)?;

    let children = parse_mp4_boxes_slice(&moov);
    let mut has_video = false;
    let mut audio_traks = Vec::new();
    for ch in &children {
        if &ch.box_type != b"trak" {
            continue;
        }
        match trak_handler_type(&moov[ch.start + ch.hdr_len..ch.end]) {
            Some(t) if &t == b"vide" => has_video = true,
            Some(t) if &t == b"soun" => audio_traks.push(*ch),
            _ => {}
        }
    }

    if !has_video || audio_traks.is_empty() {
        return Ok(false);
    }

    for tr in audio_traks {
        moov[tr.start + 4..tr.start + 8].copy_from_slice(b"free");
        moov[tr.start + tr.hdr_len..tr.end].fill(0);
    }

    file.seek(SeekFrom::Start(moov_data_pos))?;
    file.write_all(&moov)?;
    file.flush()?;
    Ok(true)
}

/// Scans `user_media_dir` and strips audio tracks from any existing MP4/MOV wallpapers.
/// Returns the number of files stripped.
pub fn strip_existing_user_media_audio(user_media_dir: &Path) -> usize {
    let Ok(entries) = fs::read_dir(user_media_dir) else {
        return 0;
    };
    let mut stripped = 0usize;
    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else { continue };
        if !ft.is_file() {
            continue;
        }
        let path = entry.path();
        let is_mp4 = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| matches!(e.to_ascii_lowercase().as_str(), "mp4" | "mov"))
            .unwrap_or(false);
        if is_mp4 && matches!(strip_mp4_audio_tracks(&path), Ok(true)) {
            stripped += 1;
        }
    }
    stripped
}

pub type Md5Cache = Arc<Mutex<HashMap<String, (u64, u64, String)>>>;

pub struct MediaServer {
    port: u16,
    shutdown: Arc<AtomicBool>,
    handle: Option<JoinHandle<()>>,
}

impl MediaServer {
    pub fn start(
        paths: Arc<AppPaths>,
        md5_cache: Md5Cache,
        preferred_port: u16,
        session_token: String,
    ) -> Result<Self> {
        let listener = if preferred_port != 0 {
            TcpListener::bind(SocketAddr::from(([127, 0, 0, 1], preferred_port)))
                .or_else(|_| TcpListener::bind(SocketAddr::from(([127, 0, 0, 1], 0))))?
        } else {
            TcpListener::bind(SocketAddr::from(([127, 0, 0, 1], 0)))?
        };
        let port = listener.local_addr()?.port();

        let shutdown = Arc::new(AtomicBool::new(false));
        let flag = Arc::clone(&shutdown);
        let token = Arc::new(session_token);
        let handle = thread::Builder::new()
            .name("agy-wp-media-http".into())
            .stack_size(256 * 1024)
            .spawn(move || {
                loop {
                    match listener.accept() {
                        Ok((stream, _)) => {
                            if flag.load(Ordering::Relaxed) {
                                break;
                            }
                            let p = Arc::clone(&paths);
                            let c = Arc::clone(&md5_cache);
                            let t = Arc::clone(&token);
                            let _ = thread::Builder::new()
                                .name("agy-wp-media-req".into())
                                .stack_size(256 * 1024)
                                .spawn(move || {
                                    let _ = handle_connection(stream, &p, &c, &t);
                                });
                        }
                        Err(_) => {
                            if flag.load(Ordering::Relaxed) {
                                break;
                            }
                            thread::sleep(Duration::from_millis(50));
                        }
                    }
                }
            })?;

        Ok(Self {
            port,
            shutdown,
            handle: Some(handle),
        })
    }

    pub fn port(&self) -> u16 {
        self.port
    }

    pub fn stop(&mut self) {
        self.shutdown.store(true, Ordering::SeqCst);
        let _ = TcpStream::connect_timeout(
            &SocketAddr::from(([127, 0, 0, 1], self.port)),
            Duration::from_millis(200),
        );
        if let Some(h) = self.handle.take() {
            let _ = h.join();
        }
    }
}

impl Drop for MediaServer {
    fn drop(&mut self) {
        self.stop();
    }
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() || a.is_empty() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn has_host_prefix(origin_lower: &str, prefix: &str) -> bool {
    let Some(rest) = origin_lower.strip_prefix(prefix) else {
        return false;
    };
    rest.is_empty() || (rest.starts_with(':') && rest[1..].bytes().all(|b| b.is_ascii_digit()))
}

fn is_allowed_origin(origin: Option<&str>) -> bool {
    let Some(raw) = origin else {
        return true;
    };
    let lower = raw.trim().to_ascii_lowercase();
    if lower == "null"
        || lower.starts_with("vscode-file://")
        || lower.starts_with("app://")
        || lower.starts_with("file://")
    {
        return true;
    }
    has_host_prefix(&lower, "https://127.0.0.1")
        || has_host_prefix(&lower, "http://127.0.0.1")
        || has_host_prefix(&lower, "https://localhost")
        || has_host_prefix(&lower, "http://localhost")
}

fn authorize_write(
    token_hdr: Option<&str>,
    origin_hdr: Option<&str>,
    expected_token: &str,
) -> bool {
    let Some(tok) = token_hdr else {
        return false;
    };
    constant_time_eq(tok.as_bytes(), expected_token.as_bytes()) && is_allowed_origin(origin_hdr)
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn modified_ms(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn get_media_kind(file_name: &str) -> Option<&'static str> {
    let ext = Path::new(file_name)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())?;
    match ext.as_str() {
        "jpg" | "jpeg" | "png" | "webp" | "avif" | "gif" => Some("image"),
        "mp4" | "webm" | "mov" => Some("video"),
        _ => None,
    }
}

fn mime_for_path(path: &Path) -> &'static str {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "mov" => "video/quicktime",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "js" => "application/javascript; charset=utf-8",
        _ => "application/octet-stream",
    }
}

fn strip_media_timestamp(file_name: &str) -> String {
    if let Some((prefix, rest)) = file_name.split_once('_') {
        if prefix.len() >= 10 && prefix.bytes().all(|b| b.is_ascii_digit()) && !rest.is_empty() {
            return rest.to_string();
        }
    }
    file_name.to_string()
}

fn percent_decode(input: &str, plus_as_space: bool) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h), Some(l)) = (
                (bytes[i + 1] as char).to_digit(16),
                (bytes[i + 2] as char).to_digit(16),
            ) {
                out.push(((h << 4) | l) as u8);
                i += 3;
                continue;
            }
        }
        if plus_as_space && bytes[i] == b'+' {
            out.push(b' ');
        } else {
            out.push(bytes[i]);
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn percent_encode_component(s: &str) -> String {
    const HEX: &[u8; 16] = b"0123456789ABCDEF";
    let mut out = String::with_capacity(s.len());
    for &b in s.as_bytes() {
        let safe = b.is_ascii_alphanumeric()
            || matches!(b, b'-' | b'_' | b'.' | b'~' | b'!' | b'\'' | b'(' | b')' | b'*');
        if safe {
            out.push(b as char);
        } else {
            out.push('%');
            out.push(HEX[(b >> 4) as usize] as char);
            out.push(HEX[(b & 0x0f) as usize] as char);
        }
    }
    out
}

fn normalize_user_media_file_name(url_or_name: &str) -> String {
    let mut s = url_or_name.trim().to_string();
    if s.is_empty() {
        return String::new();
    }
    let lower = s.to_ascii_lowercase();
    if let Some(idx) = lower.find("user_media/") {
        let after = &s[idx + "user_media/".len()..];
        let end = after.find(&['?', '#'][..]).unwrap_or(after.len());
        s = after[..end].to_string();
    }
    s = percent_decode(&s, false);
    let p = Path::new(&s);
    let Some(base) = p.file_name().and_then(|n| n.to_str()) else {
        return String::new();
    };
    if base.is_empty() || base == "." || base == ".." || base.contains('/') || base.contains('\\') {
        return String::new();
    }
    base.to_string()
}

fn cached_file_md5(path: &Path, size: u64, mtime: u64, cache: &Md5Cache) -> Result<String> {
    let key = path.to_string_lossy().into_owned();
    {
        let guard = cache.lock().unwrap();
        if let Some((sz, mt, hash)) = guard.get(&key) {
            if *sz == size && *mt == mtime {
                return Ok(hash.clone());
            }
        }
    }
    let hash = md5_file_streaming(path)?;
    {
        let mut guard = cache.lock().unwrap();
        if guard.len() > 500 {
            guard.clear();
        }
        guard.insert(key, (size, mtime, hash.clone()));
    }
    Ok(hash)
}

#[derive(Clone)]
struct ScannedItem {
    url: String,
    file_name: String,
    name: String,
    kind: &'static str,
    size: u64,
    added_at: u64,
}

pub fn scan_user_media(paths: &AppPaths, md5_cache: &Md5Cache) -> Value {
    let mut images = Vec::new();
    let mut videos = Vec::new();

    if !paths.user_media_dir.is_dir() {
        return json!({ "images": images, "videos": videos });
    }

    let cfg = read_config(&paths.config_json);
    let cfg_str = |k: &str| cfg.get(k).and_then(Value::as_str).unwrap_or("");
    let active_wp = normalize_user_media_file_name(cfg_str("customWp"));
    let active_vid = normalize_user_media_file_name(cfg_str("customVideo"));

    let Ok(entries) = fs::read_dir(&paths.user_media_dir) else {
        return json!({ "images": images, "videos": videos });
    };

    let mut by_hash: HashMap<String, (ScannedItem, bool)> = HashMap::new();
    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else { continue };
        if !ft.is_file() {
            continue;
        }
        let file_name = entry.file_name().to_string_lossy().into_owned();
        let Some(kind) = get_media_kind(&file_name) else {
            continue;
        };
        let full_path = entry.path();
        let Ok(meta) = fs::metadata(&full_path) else {
            continue;
        };
        let size = meta.len();
        let mtime = modified_ms(&meta);
        let Ok(md5) = cached_file_md5(&full_path, size, mtime, md5_cache) else {
            continue;
        };
        let item = ScannedItem {
            url: format!("user_media/{}", percent_encode_component(&file_name)),
            name: strip_media_timestamp(&file_name),
            file_name: file_name.clone(),
            kind,
            size,
            added_at: mtime,
        };
        let is_active = file_name == active_wp || file_name == active_vid;
        match by_hash.get_mut(&md5) {
            None => {
                by_hash.insert(md5, (item, is_active));
            }
            Some((existing, existing_active)) => {
                if (is_active && !*existing_active)
                    || (!*existing_active && item.added_at > existing.added_at)
                {
                    *existing = item;
                    *existing_active = is_active;
                }
            }
        }
    }

    for (_, (item, _)) in by_hash {
        let val = json!({
            "url": item.url,
            "fileName": item.file_name,
            "name": item.name,
            "kind": item.kind,
            "size": item.size,
            "addedAt": item.added_at,
        });
        match item.kind {
            "image" => images.push((item.added_at, val)),
            "video" => videos.push((item.added_at, val)),
            _ => {}
        }
    }

    images.sort_by(|a, b| b.0.cmp(&a.0));
    videos.sort_by(|a, b| b.0.cmp(&a.0));

    json!({
        "images": images.into_iter().map(|(_, v)| v).collect::<Vec<_>>(),
        "videos": videos.into_iter().map(|(_, v)| v).collect::<Vec<_>>(),
    })
}

fn cors_headers() -> &'static str {
    "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type, Range, X-Agy-Wp-Token\r\nConnection: close\r\n"
}

fn send_json(stream: &mut TcpStream, status: &str, value: &Value) -> Result<()> {
    let body = serde_json::to_vec(value)?;
    let hdr = format!(
        "HTTP/1.1 {status}\r\n{}Content-Type: application/json\r\nContent-Length: {}\r\n\r\n",
        cors_headers(),
        body.len()
    );
    stream.write_all(hdr.as_bytes())?;
    stream.write_all(&body)?;
    Ok(())
}

fn send_text(stream: &mut TcpStream, status: &str, body: &str) -> Result<()> {
    let hdr = format!(
        "HTTP/1.1 {status}\r\n{}Content-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\n\r\n",
        cors_headers(),
        body.len()
    );
    stream.write_all(hdr.as_bytes())?;
    if !body.is_empty() {
        stream.write_all(body.as_bytes())?;
    }
    Ok(())
}

fn parse_query_param(query: &str, target_key: &str) -> Option<String> {
    for pair in query.split('&') {
        if pair.is_empty() {
            continue;
        }
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        if percent_decode(k, true) == target_key {
            return Some(percent_decode(v, true));
        }
    }
    None
}

fn resolve_safe_subpath(base_dir: &Path, rel: &str) -> Option<PathBuf> {
    let decoded = percent_decode(rel, false);
    if decoded.is_empty() || decoded.contains('\0') {
        return None;
    }
    let rel_path = Path::new(&decoded);
    for comp in rel_path.components() {
        match comp {
            Component::Normal(_) => {}
            _ => return None,
        }
    }
    let base_canon = fs::canonicalize(base_dir).ok()?;
    let target_canon = fs::canonicalize(base_dir.join(rel_path)).ok()?;
    if target_canon.starts_with(&base_canon) && target_canon.is_file() {
        Some(target_canon)
    } else {
        None
    }
}

fn sanitize_upload_base(raw_name: &str) -> String {
    let decoded = raw_name.replace('\\', "/");
    let tail = decoded.rsplit('/').next().unwrap_or("media.bin");
    let cleaned: String = tail
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim_start_matches('.');
    if trimmed.is_empty() {
        "media.bin".to_string()
    } else {
        trimmed.to_string()
    }
}

struct BodyReader<'a> {
    stream: &'a mut TcpStream,
    leftover: Vec<u8>,
    pos: usize,
}

impl<'a> BodyReader<'a> {
    fn read_exact_or_eof(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        let mut total = 0usize;
        if self.pos < self.leftover.len() {
            let avail = self.leftover.len() - self.pos;
            let take = avail.min(buf.len());
            buf[..take].copy_from_slice(&self.leftover[self.pos..self.pos + take]);
            self.pos += take;
            total += take;
            if self.pos == self.leftover.len() {
                self.leftover.clear();
                self.pos = 0;
            }
        }
        while total < buf.len() {
            let n = self.stream.read(&mut buf[total..])?;
            if n == 0 {
                break;
            }
            total += n;
        }
        Ok(total)
    }

    fn read_line(&mut self) -> Result<String> {
        let mut line = Vec::with_capacity(64);
        let mut one = [0u8; 1];
        loop {
            let n = self.read_exact_or_eof(&mut one)?;
            if n == 0 {
                return Err("Unexpected EOF reading chunk header".into());
            }
            line.push(one[0]);
            if line.ends_with(b"\r\n") {
                line.truncate(line.len() - 2);
                return Ok(String::from_utf8_lossy(&line).into_owned());
            }
            if line.len() > 4096 {
                return Err("Chunk line too long".into());
            }
        }
    }
}

fn read_small_body(
    reader: &mut BodyReader<'_>,
    content_length: Option<u64>,
    is_chunked: bool,
    max_bytes: usize,
) -> std::result::Result<Vec<u8>, &'static str> {
    let mut out = Vec::new();
    if is_chunked {
        loop {
            let Ok(sz_line) = reader.read_line() else {
                return Err("Bad chunk");
            };
            let hex = sz_line.split(';').next().unwrap_or("").trim();
            let Ok(chunk_len) = usize::from_str_radix(hex, 16) else {
                return Err("Bad chunk length");
            };
            if chunk_len == 0 {
                let _ = reader.read_line();
                break;
            }
            if out.len().saturating_add(chunk_len) > max_bytes {
                return Err("Payload too large");
            }
            let cur = out.len();
            out.resize(cur + chunk_len, 0);
            if reader.read_exact_or_eof(&mut out[cur..]).unwrap_or(0) < chunk_len {
                return Err("Truncated chunk");
            }
            let mut crlf = [0u8; 2];
            let _ = reader.read_exact_or_eof(&mut crlf);
        }
        return Ok(out);
    }

    let len = content_length.unwrap_or(0);
    if len > max_bytes as u64 {
        return Err("Payload too large");
    }
    let want = len as usize;
    out.resize(want, 0);
    if want > 0 && reader.read_exact_or_eof(&mut out).unwrap_or(0) < want {
        return Err("Truncated body");
    }
    Ok(out)
}

fn handle_upload(
    stream: &mut TcpStream,
    leftover: Vec<u8>,
    query: &str,
    content_length: Option<u64>,
    is_chunked: bool,
    paths: &AppPaths,
    md5_cache: &Md5Cache,
) -> Result<()> {
    if !is_chunked {
        if let Some(len) = content_length {
            if len > MAX_UPLOAD_BYTES {
                return send_json(
                    stream,
                    "413 Payload Too Large",
                    &json!({ "error": "File too large (max 150MB)" }),
                );
            }
        }
    }

    let raw_name = parse_query_param(query, "name").unwrap_or_else(|| "custom_media.bin".into());
    let safe_base = sanitize_upload_base(&raw_name);
    let Some(media_kind) = get_media_kind(&safe_base) else {
        return send_json(
            stream,
            "400 Bad Request",
            &json!({ "error": "Unsupported media type (allowed: jpg/jpeg/png/webp/avif/gif/mp4/webm/mov)" }),
        );
    };

    fs::create_dir_all(&paths.user_media_dir)?;
    let ts = now_ms();
    let final_name = format!("{ts}_{safe_base}");
    let tmp_path = paths
        .user_media_dir
        .join(format!(".upload_{ts}_{}.tmp", std::process::id()));

    let mut reader = BodyReader {
        stream,
        leftover,
        pos: 0,
    };
    let mut tmp_file = File::create(&tmp_path)?;
    let mut hasher = Md5::new();
    let mut total_written: u64 = 0;
    let mut buf = vec![0u8; STREAM_CHUNK];

    let stream_res: std::result::Result<(), &'static str> = (|| {
        if is_chunked {
            loop {
                let sz_line = reader.read_line().map_err(|_| "Invalid chunk header")?;
                let hex = sz_line.split(';').next().unwrap_or("").trim();
                let chunk_len = usize::from_str_radix(hex, 16).map_err(|_| "Invalid chunk size")?;
                if chunk_len == 0 {
                    let _ = reader.read_line();
                    break;
                }
                if total_written.saturating_add(chunk_len as u64) > MAX_UPLOAD_BYTES {
                    return Err("File too large (max 150MB)");
                }
                let mut rem = chunk_len;
                while rem > 0 {
                    let want = rem.min(buf.len());
                    let got = reader
                        .read_exact_or_eof(&mut buf[..want])
                        .map_err(|_| "Stream read error")?;
                    if got == 0 {
                        return Err("Unexpected EOF during chunk");
                    }
                    tmp_file
                        .write_all(&buf[..got])
                        .map_err(|_| "Disk write error")?;
                    hasher.update(&buf[..got]);
                    total_written += got as u64;
                    rem -= got;
                }
                let mut crlf = [0u8; 2];
                let _ = reader.read_exact_or_eof(&mut crlf);
            }
        } else {
            let mut rem = content_length.unwrap_or(0);
            while rem > 0 {
                let want = (rem as usize).min(buf.len());
                let got = reader
                    .read_exact_or_eof(&mut buf[..want])
                    .map_err(|_| "Stream read error")?;
                if got == 0 {
                    return Err("Unexpected EOF during upload");
                }
                tmp_file
                    .write_all(&buf[..got])
                    .map_err(|_| "Disk write error")?;
                hasher.update(&buf[..got]);
                total_written += got as u64;
                rem -= got as u64;
                if total_written > MAX_UPLOAD_BYTES {
                    return Err("File too large (max 150MB)");
                }
            }
        }
        Ok(())
    })();

    drop(tmp_file);
    if let Err(err_msg) = stream_res {
        let _ = fs::remove_file(&tmp_path);
        let status = if err_msg.contains("large") {
            "413 Payload Too Large"
        } else {
            "400 Bad Request"
        };
        return send_json(stream, status, &json!({ "error": err_msg }));
    }

    let is_mp4_upload = media_kind == "video"
        && matches!(
            Path::new(&final_name)
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.to_ascii_lowercase())
                .as_deref(),
            Some("mp4" | "mov")
        );
    let upload_md5 = if is_mp4_upload && matches!(strip_mp4_audio_tracks(&tmp_path), Ok(true)) {
        md5_file_streaming(&tmp_path).unwrap_or_else(|_| hasher.finalize_hex())
    } else {
        hasher.finalize_hex()
    };

    if let Ok(entries) = fs::read_dir(&paths.user_media_dir) {
        for entry in entries.flatten() {
            let Ok(ft) = entry.file_type() else { continue };
            if !ft.is_file() {
                continue;
            }
            let existing_name = entry.file_name().to_string_lossy().into_owned();
            if existing_name.starts_with(".upload_") {
                continue;
            }
            let existing_path = entry.path();
            let Ok(meta) = fs::metadata(&existing_path) else {
                continue;
            };
            if meta.len() == total_written {
                let mtime = modified_ms(&meta);
                if let Ok(existing_md5) =
                    cached_file_md5(&existing_path, meta.len(), mtime, md5_cache)
                {
                    if existing_md5 == upload_md5 {
                        let _ = fs::remove_file(&tmp_path);
                        let resp = json!({
                            "ok": true,
                            "duplicate": true,
                            "url": format!("user_media/{}", percent_encode_component(&existing_name)),
                            "fileName": existing_name,
                            "name": strip_media_timestamp(&existing_name),
                            "kind": get_media_kind(&existing_name).unwrap_or(media_kind),
                            "size": total_written,
                        });
                        trim_working_set();
                        return send_json(stream, "200 OK", &resp);
                    }
                }
            }
        }
    }

    let dest_path = paths.user_media_dir.join(&final_name);
    fs::rename(&tmp_path, &dest_path)?;
    if let Ok(meta) = fs::metadata(&dest_path) {
        let mtime = modified_ms(&meta);
        let mut guard = md5_cache.lock().unwrap();
        guard.insert(
            dest_path.to_string_lossy().into_owned(),
            (meta.len(), mtime, upload_md5),
        );
    }
    trim_working_set();

    let resp = json!({
        "ok": true,
        "duplicate": false,
        "url": format!("user_media/{}", percent_encode_component(&final_name)),
        "fileName": final_name,
        "name": strip_media_timestamp(&final_name),
        "kind": media_kind,
        "size": total_written,
    });
    send_json(stream, "200 OK", &resp)
}

fn handle_delete_media(
    stream: &mut TcpStream,
    leftover: Vec<u8>,
    query: &str,
    content_length: Option<u64>,
    is_chunked: bool,
    paths: &AppPaths,
    md5_cache: &Md5Cache,
) -> Result<()> {
    let mut reader = BodyReader {
        stream,
        leftover,
        pos: 0,
    };
    let body_bytes = match read_small_body(&mut reader, content_length, is_chunked, MAX_JSON_BODY) {
        Ok(b) => b,
        Err(msg) => return send_json(stream, "413 Payload Too Large", &json!({ "error": msg })),
    };

    let mut target_input = parse_query_param(query, "name").unwrap_or_default();
    if target_input.is_empty() && !body_bytes.is_empty() {
        if let Ok(Value::Object(map)) = serde_json::from_slice::<Value>(&body_bytes) {
            target_input = map
                .get("url")
                .or_else(|| map.get("fileName"))
                .or_else(|| map.get("name"))
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
        }
    }

    let file_name = normalize_user_media_file_name(&target_input);
    if file_name.is_empty() {
        return send_json(
            stream,
            "400 Bad Request",
            &json!({ "error": "Invalid media target" }),
        );
    }

    let mut deleted_files = Vec::new();
    if paths.user_media_dir.is_dir() {
        if let Some(resolved) = resolve_safe_subpath(&paths.user_media_dir, &file_name) {
            if let Ok(target_meta) = fs::metadata(&resolved) {
                let target_size = target_meta.len();
                let target_md5 =
                    cached_file_md5(&resolved, target_size, modified_ms(&target_meta), md5_cache)
                        .ok();
                if let Ok(entries) = fs::read_dir(&paths.user_media_dir) {
                    for entry in entries.flatten() {
                        let Ok(ft) = entry.file_type() else { continue };
                        if !ft.is_file() {
                            continue;
                        }
                        let candidate = entry.path();
                        let Ok(c_meta) = fs::metadata(&candidate) else {
                            continue;
                        };
                        let same_file =
                            fs::canonicalize(&candidate).ok().as_ref() == Some(&resolved);
                        let same_md5 = target_md5.as_ref().is_some_and(|t_md5| {
                            c_meta.len() == target_size
                                && cached_file_md5(
                                    &candidate,
                                    c_meta.len(),
                                    modified_ms(&c_meta),
                                    md5_cache,
                                )
                                .ok()
                                .as_ref()
                                    == Some(t_md5)
                        });
                        if same_file || same_md5 {
                            if fs::remove_file(&candidate).is_ok() {
                                deleted_files.push(entry.file_name().to_string_lossy().into_owned());
                            }
                        }
                    }
                }
            }
        }
    }

    let mut deleted_set: HashSet<String> = deleted_files.iter().cloned().collect();
    deleted_set.insert(file_name);

    let cfg = read_config(&paths.config_json);
    let mut patch = Map::new();
    if let Some(v) = cfg.get("customWp").and_then(Value::as_str) {
        if deleted_set.contains(&normalize_user_media_file_name(v)) {
            patch.insert("customWp".into(), Value::String(String::new()));
        }
    }
    if let Some(v) = cfg.get("customVideo").and_then(Value::as_str) {
        if deleted_set.contains(&normalize_user_media_file_name(v)) {
            patch.insert("customVideo".into(), Value::String(String::new()));
        }
    }
    for arr_key in ["savedImages", "savedVideos"] {
        if let Some(Value::Array(arr)) = cfg.get(arr_key) {
            let filtered: Vec<Value> = arr
                .iter()
                .filter(|it| {
                    let u = it.get("url").and_then(Value::as_str).unwrap_or("");
                    !deleted_set.contains(&normalize_user_media_file_name(u))
                })
                .cloned()
                .collect();
            patch.insert(arr_key.into(), Value::Array(filtered));
        }
    }
    if !patch.is_empty() {
        let _ = save_config_merge(&paths.config_json, &patch);
    }

    let media = scan_user_media(paths, md5_cache);
    send_json(
        stream,
        "200 OK",
        &json!({ "ok": true, "deleted": deleted_files, "media": media }),
    )
}

fn serve_file(
    stream: &mut TcpStream,
    file_path: &Path,
    range_hdr: Option<&str>,
    head_only: bool,
) -> Result<()> {
    let mut file = File::open(file_path)?;
    let size = file.metadata()?.len();
    let mime = mime_for_path(file_path);

    if let Some(range_val) = range_hdr {
        if let Some(spec) = range_val.trim().strip_prefix("bytes=") {
            let mut parts = spec.splitn(2, '-');
            let start_str = parts.next().unwrap_or("").trim();
            let end_str = parts.next().unwrap_or("").trim();
            let parsed = if start_str.is_empty() {
                end_str.parse::<u64>().ok().and_then(|suffix| {
                    if suffix == 0 || size == 0 {
                        None
                    } else {
                        let s = size.saturating_sub(suffix);
                        Some((s, size - 1))
                    }
                })
            } else {
                start_str.parse::<u64>().ok().and_then(|s| {
                    if s >= size {
                        None
                    } else if end_str.is_empty() {
                        Some((s, size - 1))
                    } else {
                        end_str
                            .parse::<u64>()
                            .ok()
                            .filter(|&e| e >= s && e < size)
                            .map(|e| (s, e))
                    }
                })
            };

            let Some((start, end)) = parsed else {
                let hdr = format!(
                    "HTTP/1.1 416 Range Not Satisfiable\r\n{}Content-Range: bytes */{size}\r\nContent-Length: 0\r\n\r\n",
                    cors_headers()
                );
                stream.write_all(hdr.as_bytes())?;
                return Ok(());
            };

            let len = end - start + 1;
            let hdr = format!(
                "HTTP/1.1 206 Partial Content\r\n{}Content-Range: bytes {start}-{end}/{size}\r\nAccept-Ranges: bytes\r\nCache-Control: public, max-age=86400\r\nContent-Length: {len}\r\nContent-Type: {mime}\r\n\r\n",
                cors_headers()
            );
            stream.write_all(hdr.as_bytes())?;
            if !head_only {
                file.seek(SeekFrom::Start(start))?;
                stream_copy_exact(&mut file, stream, len)?;
            }
            return Ok(());
        }
    }

    let hdr = format!(
        "HTTP/1.1 200 OK\r\n{}Accept-Ranges: bytes\r\nCache-Control: public, max-age=86400\r\nContent-Length: {size}\r\nContent-Type: {mime}\r\n\r\n",
        cors_headers()
    );
    stream.write_all(hdr.as_bytes())?;
    if !head_only {
        stream_copy_exact(&mut file, stream, size)?;
    }
    Ok(())
}

fn stream_copy_exact(file: &mut File, stream: &mut TcpStream, mut remaining: u64) -> Result<()> {
    let total = remaining;
    let mut buf = vec![0u8; (remaining as usize).min(STREAM_CHUNK).max(1)];
    while remaining > 0 {
        let want = (remaining as usize).min(buf.len());
        let n = file.read(&mut buf[..want])?;
        if n == 0 {
            break;
        }
        stream.write_all(&buf[..n])?;
        remaining -= n as u64;
    }
    drop(buf);
    if total >= 256 * 1024 {
        trim_working_set();
    }
    Ok(())
}

fn handle_connection(
    mut stream: TcpStream,
    paths: &AppPaths,
    md5_cache: &Md5Cache,
    session_token: &str,
) -> Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(15)))?;
    stream.set_write_timeout(Some(Duration::from_secs(30)))?;
    let _ = stream.set_nodelay(true);

    let mut raw = Vec::with_capacity(2048);
    let mut tmp = [0u8; 2048];
    let header_end = loop {
        let n = stream.read(&mut tmp)?;
        if n == 0 {
            return Ok(());
        }
        raw.extend_from_slice(&tmp[..n]);
        if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
            break pos;
        }
        if raw.len() > 32 * 1024 {
            return send_text(
                &mut stream,
                "431 Request Header Fields Too Large",
                "Headers too large",
            );
        }
    };

    let header_str = String::from_utf8_lossy(&raw[..header_end]).into_owned();
    let leftover = raw[header_end + 4..].to_vec();

    let mut lines = header_str.lines();
    let req_line = lines.next().unwrap_or("");
    let mut req_parts = req_line.split_whitespace();
    let method = req_parts.next().unwrap_or("");
    let target = req_parts.next().unwrap_or("/");

    let mut content_length: Option<u64> = None;
    let mut is_chunked = false;
    let mut range_hdr: Option<String> = None;
    let mut token_hdr: Option<String> = None;
    let mut origin_hdr: Option<String> = None;

    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            let key = k.trim();
            let val = v.trim();
            if key.eq_ignore_ascii_case("content-length") {
                content_length = val.parse::<u64>().ok();
            } else if key.eq_ignore_ascii_case("transfer-encoding")
                && val.to_ascii_lowercase().contains("chunked")
            {
                is_chunked = true;
            } else if key.eq_ignore_ascii_case("range") {
                range_hdr = Some(val.to_string());
            } else if key.eq_ignore_ascii_case("x-agy-wp-token") {
                token_hdr = Some(val.to_string());
            } else if key.eq_ignore_ascii_case("origin") {
                origin_hdr = Some(val.to_string());
            }
        }
    }

    if method == "OPTIONS" {
        let hdr = format!(
            "HTTP/1.1 204 No Content\r\n{}Content-Length: 0\r\n\r\n",
            cors_headers()
        );
        stream.write_all(hdr.as_bytes())?;
        return Ok(());
    }

    let (raw_path, query) = target.split_once('?').unwrap_or((target, ""));
    let pathname = percent_decode(raw_path, false);

    if method == "GET" && pathname == "/user_media_list" {
        let mut val = scan_user_media(paths, md5_cache);
        if let Some(obj) = val.as_object_mut() {
            obj.insert("ok".into(), Value::Bool(true));
        }
        return send_json(&mut stream, "200 OK", &val);
    }

    if method == "POST" && pathname == "/upload" {
        if !authorize_write(token_hdr.as_deref(), origin_hdr.as_deref(), session_token) {
            return send_json(
                &mut stream,
                "401 Unauthorized",
                &json!({ "error": "Unauthorized" }),
            );
        }
        return handle_upload(
            &mut stream,
            leftover,
            query,
            content_length,
            is_chunked,
            paths,
            md5_cache,
        );
    }

    if method == "POST" && pathname == "/delete_media" {
        if !authorize_write(token_hdr.as_deref(), origin_hdr.as_deref(), session_token) {
            return send_json(
                &mut stream,
                "401 Unauthorized",
                &json!({ "error": "Unauthorized" }),
            );
        }
        return handle_delete_media(
            &mut stream,
            leftover,
            query,
            content_length,
            is_chunked,
            paths,
            md5_cache,
        );
    }

    if method == "GET" || method == "HEAD" {
        let head_only = method == "HEAD";
        let resolved = if let Some(rel) = pathname.strip_prefix("/user_media/") {
            resolve_safe_subpath(&paths.user_media_dir, rel)
        } else if let Some(rel) = pathname.strip_prefix("/engine/") {
            if rel == "studio.js" {
                resolve_safe_subpath(&paths.dist_dir, rel)
                    .or_else(|| resolve_safe_subpath(&paths.root.join("engine"), rel))
            } else {
                None
            }
        } else {
            None
        };

        if let Some(file_path) = resolved {
            return serve_file(&mut stream, &file_path, range_hdr.as_deref(), head_only);
        }
    }

    send_text(&mut stream, "404 Not Found", "Not found")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    const TEST_TOKEN: &str = "0123456789abcdef0123456789abcdef";

    fn http_raw(port: u16, req_bytes: &[u8]) -> (u16, String, Vec<u8>) {
        let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
        s.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
        s.write_all(req_bytes).unwrap();
        let mut resp = Vec::new();
        s.read_to_end(&mut resp).unwrap();
        let pos = resp.windows(4).position(|w| w == b"\r\n\r\n").unwrap();
        let hdr = String::from_utf8_lossy(&resp[..pos]).into_owned();
        let status: u16 = hdr
            .lines()
            .next()
            .unwrap()
            .split_whitespace()
            .nth(1)
            .unwrap()
            .parse()
            .unwrap();
        (status, hdr, resp[pos + 4..].to_vec())
    }

    #[test]
    fn serves_user_media_range_206_and_blocks_traversal() {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("agy_wp_media_range_{stamp}"));
        let media = root.join("themes").join("user_media");
        fs::create_dir_all(&media).unwrap();
        fs::write(media.join("sample.webm"), b"0123456789ABCDEF").unwrap();
        fs::write(media.join("pic.avif"), b"AVIF_BYTES").unwrap();
        fs::write(root.join("secret.txt"), b"nope").unwrap();

        let paths = Arc::new(AppPaths::discover(Some(&root)));
        let cache = Arc::new(Mutex::new(HashMap::new()));
        let mut srv = MediaServer::start(paths, cache, 0, TEST_TOKEN.into()).unwrap();
        let port = srv.port();

        let (st_ok, hdr_ok, body_ok) = http_raw(
            port,
            format!("GET /user_media/sample.webm HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n").as_bytes(),
        );
        assert_eq!(st_ok, 200);
        assert!(hdr_ok.contains("Content-Type: video/webm"));
        assert_eq!(body_ok, b"0123456789ABCDEF");

        let (st_avif, hdr_avif, _) = http_raw(
            port,
            format!("GET /user_media/pic.avif HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n").as_bytes(),
        );
        assert_eq!(st_avif, 200);
        assert!(hdr_avif.contains("Content-Type: image/avif"));

        let (st_part, hdr_part, body_part) = http_raw(
            port,
            format!("GET /user_media/sample.webm HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nRange: bytes=2-7\r\nConnection: close\r\n\r\n").as_bytes(),
        );
        assert_eq!(st_part, 206);
        assert!(hdr_part.contains("Content-Range: bytes 2-7/16"));
        assert_eq!(body_part, b"234567");

        let (st_bad_range, _, _) = http_raw(
            port,
            format!("GET /user_media/sample.webm HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nRange: bytes=99-120\r\nConnection: close\r\n\r\n").as_bytes(),
        );
        assert_eq!(st_bad_range, 416);

        let (st_trav, _, _) = http_raw(
            port,
            format!("GET /user_media/../../secret.txt HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n").as_bytes(),
        );
        assert_eq!(st_trav, 404);

        srv.stop();
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn upload_auth_dedup_list_and_delete_media_roundtrip() {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("agy_wp_media_upload_{stamp}"));
        fs::create_dir_all(root.join("themes").join("user_media")).unwrap();
        let paths = Arc::new(AppPaths::discover(Some(&root)));
        let cache = Arc::new(Mutex::new(HashMap::new()));
        let mut srv = MediaServer::start(Arc::clone(&paths), cache, 0, TEST_TOKEN.into()).unwrap();
        let port = srv.port();

        let payload = b"FAKE_MP4_STREAM_PAYLOAD_1234567890";

        // Missing token -> 401
        let req_no_tok = [
            format!(
                "POST /upload?name=clip.mp4 HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                payload.len()
            )
            .into_bytes(),
            payload.to_vec(),
        ]
        .concat();
        assert_eq!(http_raw(port, &req_no_tok).0, 401);

        // Wrong origin -> 401
        let req_bad_origin = [
            format!(
                "POST /upload?name=clip.mp4 HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nOrigin: https://evil.example\r\nX-Agy-Wp-Token: {TEST_TOKEN}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                payload.len()
            )
            .into_bytes(),
            payload.to_vec(),
        ]
        .concat();
        assert_eq!(http_raw(port, &req_bad_origin).0, 401);

        // Valid token & allowed origin -> 200
        let req1 = [
            format!(
                "POST /upload?name=live%20clip.mp4 HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nOrigin: https://127.0.0.1:53265\r\nX-Agy-Wp-Token: {TEST_TOKEN}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                payload.len()
            )
            .into_bytes(),
            payload.to_vec(),
        ]
        .concat();
        let (st1, _, b1) = http_raw(port, &req1);
        assert_eq!(st1, 200);
        let j1: Value = serde_json::from_slice(&b1).unwrap();
        assert_eq!(j1["ok"], true);
        assert_eq!(j1["duplicate"], false);
        assert_eq!(j1["kind"], "video");
        let url1 = j1["url"].as_str().unwrap().to_string();

        let mut cfg_patch = Map::new();
        cfg_patch.insert("customVideo".into(), Value::String(url1.clone()));
        save_config_merge(&paths.config_json, &cfg_patch).unwrap();

        let (st2, _, b2) = http_raw(port, &req1);
        assert_eq!(st2, 200);
        let j2: Value = serde_json::from_slice(&b2).unwrap();
        assert_eq!(j2["duplicate"], true);
        assert_eq!(j2["url"], url1);

        let (st_list, _, b_list) = http_raw(
            port,
            format!("GET /user_media_list HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n").as_bytes(),
        );
        assert_eq!(st_list, 200);
        let j_list: Value = serde_json::from_slice(&b_list).unwrap();
        assert_eq!(j_list["videos"].as_array().unwrap().len(), 1);
        assert!(j_list.get("audios").is_none());

        let del_body = serde_json::to_vec(&json!({ "url": url1 })).unwrap();
        let req_del_unauth = [
            format!(
                "POST /delete_media HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                del_body.len()
            )
            .into_bytes(),
            del_body.clone(),
        ]
        .concat();
        assert_eq!(http_raw(port, &req_del_unauth).0, 401);

        let req_del = [
            format!(
                "POST /delete_media HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nOrigin: https://127.0.0.1:53265\r\nX-Agy-Wp-Token: {TEST_TOKEN}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                del_body.len()
            )
            .into_bytes(),
            del_body,
        ]
        .concat();
        let (st_del, _, b_del) = http_raw(port, &req_del);
        assert_eq!(st_del, 200);
        let j_del: Value = serde_json::from_slice(&b_del).unwrap();
        assert_eq!(j_del["media"]["videos"].as_array().unwrap().len(), 0);
        let cfg_after = read_config(&paths.config_json);
        assert_eq!(
            cfg_after.get("customVideo"),
            Some(&Value::String(String::new()))
        );

        srv.stop();
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn strips_mp4_audio_track_preserving_video_and_offsets() {
        fn make_box(fourcc: &[u8; 4], payload: &[u8]) -> Vec<u8> {
            let sz = (8 + payload.len()) as u32;
            let mut out = Vec::with_capacity(sz as usize);
            out.extend_from_slice(&sz.to_be_bytes());
            out.extend_from_slice(fourcc);
            out.extend_from_slice(payload);
            out
        }
        fn make_hdlr(handler: &[u8; 4]) -> Vec<u8> {
            let mut body = vec![0u8; 16];
            body[8..12].copy_from_slice(handler);
            make_box(b"hdlr", &body)
        }

        let ftyp = make_box(b"ftyp", b"isom\0\0\x02\0isom");
        let vide_trak = make_box(b"trak", &make_box(b"mdia", &make_hdlr(b"vide")));
        let soun_trak = make_box(b"trak", &make_box(b"mdia", &make_hdlr(b"soun")));
        let mut moov_body = Vec::new();
        moov_body.extend_from_slice(&vide_trak);
        moov_body.extend_from_slice(&soun_trak);
        let moov = make_box(b"moov", &moov_body);
        let mdat = make_box(b"mdat", &[0xAAu8; 32]);

        let mut mp4 = Vec::new();
        mp4.extend_from_slice(&ftyp);
        mp4.extend_from_slice(&moov);
        mp4.extend_from_slice(&mdat);
        let orig_len = mp4.len();
        let mdat_off = ftyp.len() + moov.len();

        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let fp = std::env::temp_dir().join(format!("agy_wp_strip_audio_{stamp}.mp4"));
        fs::write(&fp, &mp4).unwrap();

        assert!(strip_mp4_audio_tracks(&fp).unwrap());
        // Second pass must be a no-op
        assert!(!strip_mp4_audio_tracks(&fp).unwrap());

        let after = fs::read(&fp).unwrap();
        let _ = fs::remove_file(&fp);
        assert_eq!(after.len(), orig_len);
        assert_eq!(&after[mdat_off..], &mdat[..]);
        assert!(after.windows(4).any(|w| w == b"vide"));
        assert!(!after.windows(4).any(|w| w == b"soun"));
        assert!(after.windows(4).any(|w| w == b"free"));
    }
}
