//! Lazy HTTP Payload Compiler: merges themes/themes.json + engine/core.js -> dist/wallpaper_payload.js
//! and emits compacted `studio.js` beside it.

use crate::config::atomic_write;
use crate::md5::Md5;
use crate::Result;
use serde_json::{Map, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Instant;

const ASSET_KEYS: &[&str] = &["wallpaper", "wallpaperVideo"];
const PLACEHOLDER: &str = "/*__THEMES_PLACEHOLDER__*/{}";
const BUILD_VER_PLACEHOLDER: &str = r#"/*__BUILD_VER_PLACEHOLDER__*/"dev""#;
const BUILD_VER_SENTINEL: &str = "\"__AGY_WP_BUILD_VER__\"";
const LAZY_MODULES: &[&str] = &["studio.js"];

#[derive(Copy, Clone, PartialEq, Eq)]
enum PrevTok {
    None,
    /// Previous token cannot end an expression/statement (operators, open parens/brackets/braces, `;`, `,`, keywords like `return`/`if`/`else`).
    OpenOrOp,
    /// Restricted keyword (`return`, `throw`, `break`, `continue`, `yield`) where a following newline is significant for ASI.
    RestrictedKw,
    /// Expression-ending token (identifier, number, string, template, regex, `)`, `]`, `}`, `++`, `--`).
    ExprEnd,
}

fn is_ident_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_' || b == b'$'
}

fn is_ident_start(b: u8) -> bool {
    b.is_ascii_alphabetic() || b == b'_' || b == b'$'
}

/// Token-aware, ASI-safe JS compactor (zero external deps):
/// strips comments (`//`, `/* */`), collapses non-semantic whitespace & redundant newlines,
/// while preserving strings, template literals (`${...}`), and regex literals verbatim.
pub fn compact_js(src: &str) -> String {
    let bytes = src.as_bytes();
    let n = bytes.len();
    let mut out = String::with_capacity(n);
    let mut i = 0;
    let mut prev_tok = PrevTok::None;
    let mut prev_byte: u8 = 0;
    let mut pending_space = false;
    let mut pending_nl = false;
    // Stack of brace depths for active `${...}` interpolations inside template literals.
    let mut tpl_brace_stack: Vec<usize> = Vec::new();
    let mut brace_depth: usize = 0;

    let emit_sep = |out: &mut String,
                    prev_tok: PrevTok,
                    prev_byte: u8,
                    next_byte: u8,
                    pending_space: &mut bool,
                    pending_nl: &mut bool| {
        if !*pending_space && !*pending_nl {
            return;
        }
        let had_nl = *pending_nl;
        *pending_space = false;
        *pending_nl = false;
        if out.is_empty() {
            return;
        }
        let need_nl = had_nl
            && match prev_tok {
                PrevTok::RestrictedKw => true,
                PrevTok::ExprEnd => !matches!(next_byte, b';' | b',' | b'}' | b')' | b']'),
                PrevTok::OpenOrOp | PrevTok::None => false,
            };
        if need_nl {
            out.push('\n');
            return;
        }
        let need_space = (is_ident_byte(prev_byte) && is_ident_byte(next_byte))
            || (prev_byte == b'+' && next_byte == b'+')
            || (prev_byte == b'-' && next_byte == b'-')
            || (prev_byte == b'/' && matches!(next_byte, b'/' | b'*'));
        if need_space {
            out.push(' ');
        }
    };

    while i < n {
        let b = bytes[i];

        // 1. Whitespace
        if matches!(b, b' ' | b'\t' | b'\r' | b'\n') {
            if b == b'\n' {
                pending_nl = true;
            } else {
                pending_space = true;
            }
            i += 1;
            continue;
        }

        // 2. Single-line comment `//...`
        if b == b'/' && i + 1 < n && bytes[i + 1] == b'/' {
            i += 2;
            while i < n && bytes[i] != b'\n' {
                i += 1;
            }
            continue;
        }

        // 3. Block comment `/*...*/`
        if b == b'/' && i + 1 < n && bytes[i + 1] == b'*' {
            i += 2;
            while i + 1 < n && !(bytes[i] == b'*' && bytes[i + 1] == b'/') {
                if bytes[i] == b'\n' {
                    pending_nl = true;
                }
                i += 1;
            }
            if i + 1 < n {
                i += 2;
            }
            pending_space = true;
            continue;
        }

        // 4. Quoted strings `'...'` or `"..."`
        if b == b'\'' || b == b'"' {
            emit_sep(&mut out, prev_tok, prev_byte, b, &mut pending_space, &mut pending_nl);
            let quote = b;
            let start = i;
            i += 1;
            while i < n {
                let c = bytes[i];
                if c == b'\\' {
                    i = (i + 2).min(n);
                    continue;
                }
                i += 1;
                if c == quote {
                    break;
                }
            }
            out.push_str(&src[start..i]);
            prev_tok = PrevTok::ExprEnd;
            prev_byte = quote;
            continue;
        }

        // 5. Template literal `` `...` `` (and continuation after closing `}` of `${...}`)
        let resume_tpl = b == b'}' && tpl_brace_stack.last().copied() == Some(brace_depth);
        if b == b'`' || resume_tpl {
            if b == b'`' {
                emit_sep(&mut out, prev_tok, prev_byte, b, &mut pending_space, &mut pending_nl);
            } else {
                // Closing `}` of `${...}`: no leading space/newline needed
                pending_space = false;
                pending_nl = false;
                tpl_brace_stack.pop();
            }
            let start = i;
            i += 1;
            let mut entered_interp = false;
            while i < n {
                let c = bytes[i];
                if c == b'\\' {
                    i = (i + 2).min(n);
                    continue;
                }
                if c == b'$' && i + 1 < n && bytes[i + 1] == b'{' {
                    i += 2;
                    entered_interp = true;
                    break;
                }
                i += 1;
                if c == b'`' {
                    break;
                }
            }
            out.push_str(&src[start..i]);
            if entered_interp {
                tpl_brace_stack.push(brace_depth);
                prev_tok = PrevTok::OpenOrOp;
                prev_byte = b'{';
            } else {
                prev_tok = PrevTok::ExprEnd;
                prev_byte = b'`';
            }
            continue;
        }

        // 6. Regex literal `/.../[flags]` when `/` cannot be division
        if b == b'/' && !matches!(prev_tok, PrevTok::ExprEnd) {
            emit_sep(&mut out, prev_tok, prev_byte, b, &mut pending_space, &mut pending_nl);
            let start = i;
            i += 1;
            let mut in_class = false;
            while i < n {
                let c = bytes[i];
                if c == b'\\' {
                    i = (i + 2).min(n);
                    continue;
                }
                if c == b'[' {
                    in_class = true;
                } else if c == b']' {
                    in_class = false;
                } else if c == b'/' && !in_class {
                    i += 1;
                    while i < n && bytes[i].is_ascii_alphabetic() {
                        i += 1;
                    }
                    break;
                }
                i += 1;
            }
            out.push_str(&src[start..i]);
            prev_tok = PrevTok::ExprEnd;
            prev_byte = bytes[i - 1];
            continue;
        }

        // 7. Identifiers & keywords
        if is_ident_start(b) {
            emit_sep(&mut out, prev_tok, prev_byte, b, &mut pending_space, &mut pending_nl);
            let start = i;
            i += 1;
            while i < n && is_ident_byte(bytes[i]) {
                i += 1;
            }
            let word = &src[start..i];
            out.push_str(word);
            prev_byte = bytes[i - 1];
            prev_tok = match word {
                "return" | "throw" | "break" | "continue" | "yield" => PrevTok::RestrictedKw,
                "case" | "delete" | "do" | "else" | "in" | "instanceof" | "new" | "of"
                | "typeof" | "void" | "await" | "const" | "let" | "var" | "function" | "async"
                | "class" | "extends" | "if" | "while" | "for" | "switch" | "try" | "catch"
                | "finally" | "export" | "import" | "default" => PrevTok::OpenOrOp,
                _ => PrevTok::ExprEnd,
            };
            continue;
        }

        // 8. Numeric literals (including hex/dec/float/exp)
        if b.is_ascii_digit() {
            emit_sep(&mut out, prev_tok, prev_byte, b, &mut pending_space, &mut pending_nl);
            let start = i;
            i += 1;
            while i < n
                && (bytes[i].is_ascii_alphanumeric()
                    || bytes[i] == b'.'
                    || bytes[i] == b'_'
                    || (matches!(bytes[i], b'+' | b'-')
                        && matches!(bytes[i - 1], b'e' | b'E')))
            {
                i += 1;
            }
            out.push_str(&src[start..i]);
            prev_tok = PrevTok::ExprEnd;
            prev_byte = bytes[i - 1];
            continue;
        }

        // 9. Punctuators & operators
        emit_sep(&mut out, prev_tok, prev_byte, b, &mut pending_space, &mut pending_nl);
        if (b == b'+' && i + 1 < n && bytes[i + 1] == b'+')
            || (b == b'-' && i + 1 < n && bytes[i + 1] == b'-')
        {
            out.push(b as char);
            out.push(b as char);
            prev_byte = b;
            prev_tok = PrevTok::ExprEnd;
            i += 2;
            continue;
        }
        if b == b'{' {
            brace_depth += 1;
        } else if b == b'}' && brace_depth > 0 {
            brace_depth -= 1;
        }
        // Copy UTF-8 char or ASCII punctuator safely
        let ch = src[i..].chars().next().unwrap();
        out.push(ch);
        let clen = ch.len_utf8();
        prev_byte = bytes[i + clen - 1];
        prev_tok = match b {
            b')' | b']' | b'}' => PrevTok::ExprEnd,
            _ => PrevTok::OpenOrOp,
        };
        i += clen;
    }

    out
}

#[derive(Debug, Clone)]
pub struct BuildOptions {
    pub themes_path: PathBuf,
    pub engine_path: PathBuf,
    pub out_path: PathBuf,
}

#[derive(Debug, Clone)]
pub struct BuildReport {
    pub out_path: PathBuf,
    pub size_bytes: usize,
    pub theme_names: Vec<String>,
    pub elapsed_ms: u128,
}

#[derive(Debug, Clone)]
pub struct ThemeSummary {
    pub name: String,
    pub concept: String,
    pub is_light: bool,
    pub has_wallpaper: bool,
    pub has_video: bool,
}

fn percent_encode_svg(svg_text: &str) -> String {
    let mut out = String::with_capacity("data:image/svg+xml,".len() + svg_text.len() + 32);
    out.push_str("data:image/svg+xml,");
    const HEX: &[u8; 16] = b"0123456789ABCDEF";
    for &b in svg_text.as_bytes() {
        let keep = b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~');
        if keep {
            out.push(b as char);
        } else {
            out.push('%');
            out.push(HEX[(b >> 4) as usize] as char);
            out.push(HEX[(b & 0x0f) as usize] as char);
        }
    }
    out
}

fn normalize_rel_asset(trimmed: &str) -> String {
    trimmed
        .replace('\\', "/")
        .trim_start_matches("./")
        .trim_start_matches('/')
        .to_string()
}

pub fn resolve_asset_value(value: &Value, themes_dir: &Path) -> Result<Value> {
    let Some(s) = value.as_str() else {
        return Ok(value.clone());
    };
    let trimmed = s.trim();
    if trimmed.is_empty()
        || trimmed.starts_with("data:")
        || trimmed.starts_with("http://")
        || trimmed.starts_with("https://")
    {
        return Ok(Value::String(trimmed.to_string()));
    }

    let raw_path = Path::new(trimmed);
    let asset_path = if raw_path.is_absolute() {
        raw_path.to_path_buf()
    } else {
        themes_dir.join(raw_path)
    };
    if !asset_path.is_file() {
        return Err(format!(
            "Theme asset not found: {} (resolved: {})",
            trimmed,
            asset_path.display()
        )
        .into());
    }

    let ext = asset_path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();

    if ext == "svg" {
        let svg_text = fs::read_to_string(&asset_path)?;
        return Ok(Value::String(percent_encode_svg(&svg_text)));
    }

    Ok(Value::String(normalize_rel_asset(trimmed)))
}

pub fn build_payload(opts: &BuildOptions) -> Result<BuildReport> {
    let started = Instant::now();

    if !opts.themes_path.is_file() {
        return Err(format!("themes.json not found: {}", opts.themes_path.display()).into());
    }
    if !opts.engine_path.is_file() {
        return Err(format!("core.js not found: {}", opts.engine_path.display()).into());
    }

    let themes_text = fs::read_to_string(&opts.themes_path)?;
    let parsed: Value = serde_json::from_str(&themes_text)?;
    let themes_map = parsed
        .as_object()
        .filter(|m| !m.is_empty())
        .ok_or("themes.json must be a non-empty JSON object keyed by theme name.")?;

    let themes_dir = opts.themes_path.parent().unwrap_or_else(|| Path::new("."));
    let mut resolved_themes = Map::with_capacity(themes_map.len());
    let mut theme_names = Vec::with_capacity(themes_map.len());

    for (name, cfg_val) in themes_map {
        let cfg_obj = cfg_val
            .as_object()
            .ok_or_else(|| format!("Theme '{name}' must be a JSON object."))?;
        let mut copied = cfg_obj.clone();
        for key in ASSET_KEYS {
            if let Some(val) = copied.get(*key) {
                let resolved = resolve_asset_value(val, themes_dir)?;
                if resolved.as_str().map(|s| s.is_empty()).unwrap_or(false) {
                    copied.remove(*key);
                } else {
                    copied.insert((*key).to_string(), resolved);
                }
            }
        }
        // Strip CLI-only / unused keys from the embedded runtime payload
        copied.remove("concept");
        copied.remove("textColor");
        theme_names.push(name.clone());
        resolved_themes.insert(name.clone(), Value::Object(copied));
    }

    let engine_src = fs::read_to_string(&opts.engine_path)?;
    let matches = engine_src.matches(PLACEHOLDER).count();
    if matches != 1 {
        return Err(format!(
            "Expected exactly 1 '{PLACEHOLDER}' placeholder in {}, found {matches}.",
            opts.engine_path.display()
        )
        .into());
    }

    let themes_json = serde_json::to_string(&Value::Object(resolved_themes))?;
    let mut compiled = engine_src.replacen(PLACEHOLDER, &themes_json, 1);
    let has_ver_placeholder = compiled.contains(BUILD_VER_PLACEHOLDER);
    if has_ver_placeholder {
        compiled = compiled.replacen(BUILD_VER_PLACEHOLDER, BUILD_VER_SENTINEL, 1);
    }

    let engine_dir = opts.engine_path.parent().unwrap_or_else(|| Path::new("."));
    let out_dir = opts.out_path.parent().unwrap_or_else(|| Path::new("."));
    let mut compacted_lazy: Vec<(PathBuf, String)> = Vec::new();
    let mut ver_hasher = Md5::new();
    for mod_name in LAZY_MODULES {
        let src_path = engine_dir.join(mod_name);
        if src_path.is_file() {
            let mod_src = fs::read_to_string(&src_path)?;
            let compacted = compact_js(&mod_src);
            ver_hasher.update(compacted.as_bytes());
            compacted_lazy.push((out_dir.join(mod_name), compacted));
        }
    }

    let pre_compact = compact_js(&compiled);
    ver_hasher.update(pre_compact.as_bytes());
    let build_ver = &ver_hasher.finalize_hex()[..8];
    let final_payload = if has_ver_placeholder {
        pre_compact.replacen(BUILD_VER_SENTINEL, &format!("\"{build_ver}\""), 1)
    } else {
        pre_compact
    };

    let size_bytes = final_payload.len();
    atomic_write(&opts.out_path, final_payload.as_bytes())?;
    for (dest, content) in compacted_lazy {
        atomic_write(&dest, content.as_bytes())?;
    }

    Ok(BuildReport {
        out_path: opts.out_path.clone(),
        size_bytes,
        theme_names,
        elapsed_ms: started.elapsed().as_millis(),
    })
}

pub fn list_themes(themes_path: &Path) -> Result<Vec<ThemeSummary>> {
    let text = fs::read_to_string(themes_path)?;
    let parsed: Value = serde_json::from_str(&text)?;
    let map = parsed
        .as_object()
        .ok_or("themes.json must be a JSON object.")?;
    let mut out = Vec::with_capacity(map.len());
    for (name, val) in map {
        let obj = val.as_object();
        let concept = obj
            .and_then(|o| o.get("concept"))
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let is_light = obj
            .and_then(|o| o.get("isLight"))
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let has_wallpaper = obj
            .and_then(|o| o.get("wallpaper"))
            .and_then(Value::as_str)
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false);
        let has_video = obj
            .and_then(|o| o.get("wallpaperVideo"))
            .and_then(Value::as_str)
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false);
        out.push(ThemeSummary {
            name: name.clone(),
            concept,
            is_light,
            has_wallpaper,
            has_video,
        });
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::paths::AppPaths;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn builds_lazy_http_payload_from_real_repo() {
        let paths = AppPaths::discover(Some(Path::new(env!("CARGO_MANIFEST_DIR"))));
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let tmp_dir = std::env::temp_dir().join(format!("agy_wp_build_{stamp}"));
        let tmp_out = tmp_dir.join("wallpaper_payload.js");

        let report = build_payload(&BuildOptions {
            themes_path: paths.themes_json.clone(),
            engine_path: paths.engine_js.clone(),
            out_path: tmp_out.clone(),
        })
        .expect("build_payload should succeed on real repo");

        assert_eq!(
            report.theme_names,
            vec![
                "Midnight Obsidian",
                "Aurora Violet",
                "Warm Amber",
                "Daylight Crystal"
            ]
        );
        assert!(
            report.size_bytes < 90_000,
            "Compacted payload should be < 90 KB, got {} bytes",
            report.size_bytes
        );

        let compiled = fs::read_to_string(&tmp_out).unwrap();
        for js_file in ["wallpaper_payload.js", "studio.js"] {
            let fp = tmp_dir.join(js_file);
            assert!(fp.is_file(), "Missing emitted JS module: {}", fp.display());
            let node_status = std::process::Command::new("node")
                .arg("--check")
                .arg(&fp)
                .status()
                .expect("node --check should execute");
            assert!(node_status.success(), "node --check failed on {js_file}");
        }
        assert!(!tmp_dir.join("boot.js").exists());
        assert!(!tmp_dir.join("reveal.js").exists());
        let _ = fs::remove_dir_all(&tmp_dir);

        assert!(!compiled.contains(PLACEHOLDER));
        assert!(!compiled.contains(BUILD_VER_PLACEHOLDER));

        let summaries = list_themes(&paths.themes_json).unwrap();
        assert_eq!(summaries.len(), 4);
    }

    #[test]
    fn compact_js_preserves_regex_templates_and_asi() {
        let sample = r#"
// top comment
const re = /https?:\/\/[a-z/]+/i;
const div = (a + b) / 2 / c;
/* multi-line
   block comment */
function demo(x) {
  const obj = { a: 1, b: `hello ${x ? { k: "/*" } : 'ok'} world` };
  if (x) {
    return
    obj;
  }
  return a + ++b;
}
"#;
        let out = compact_js(sample);
        assert!(out.contains("/https?:\\/\\/[a-z/]+/i"));
        assert!(out.contains("(a+b)/2/c;"));
        assert!(out.contains("`hello ${x?{k:\"/*\"}:'ok'} world`"));
        assert!(out.contains("return\nobj;"));
        assert!(out.contains("a+ ++b;"));
        assert!(!out.contains("top comment"));
        assert!(!out.contains("block comment"));
    }

    #[test]
    fn missing_asset_returns_error() {
        let paths = AppPaths::discover(Some(Path::new(env!("CARGO_MANIFEST_DIR"))));
        let err = resolve_asset_value(&Value::String("assets/does_not_exist.png".into()), &paths.themes_dir)
            .unwrap_err();
        assert!(err.to_string().contains("Theme asset not found"));
    }
}
