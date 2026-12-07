use std::env;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone)]
pub struct AppPaths {
    pub root: PathBuf,
    pub themes_dir: PathBuf,
    pub user_media_dir: PathBuf,
    pub themes_json: PathBuf,
    pub engine_js: PathBuf,
    pub dist_dir: PathBuf,
    pub payload_js: PathBuf,
    pub config_json: PathBuf,
    pub pid_file: PathBuf,
    pub log_file: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PortInfo {
    pub port: u16,
    pub token: String,
    pub port_file: PathBuf,
}

fn looks_like_repo_root(dir: &Path) -> bool {
    dir.join("themes").join("themes.json").is_file()
        || dir.join("engine").join("core.js").is_file()
        || dir.join("dist").join("wallpaper_payload.js").is_file()
}

impl AppPaths {
    pub fn discover(explicit_root: Option<&Path>) -> Self {
        let root = resolve_root_dir(explicit_root);
        let config_json = env::var_os("AGY_WP_CONFIG_PATH")
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| root.join("wallpaper_config.json"));
        let themes_dir = root.join("themes");
        let user_media_dir = themes_dir.join("user_media");
        let dist_dir = root.join("dist");
        Self {
            themes_json: themes_dir.join("themes.json"),
            themes_dir,
            user_media_dir,
            engine_js: root.join("engine").join("core.js"),
            payload_js: dist_dir.join("wallpaper_payload.js"),
            dist_dir,
            config_json,
            pid_file: root.join("daemon.pid"),
            log_file: root.join("daemon.log"),
            root,
        }
    }
}

fn normalize_path(p: PathBuf) -> PathBuf {
    #[cfg(windows)]
    {
        let s = p.to_string_lossy();
        if let Some(stripped) = s.strip_prefix(r"\\?\") {
            if !stripped.starts_with("UNC\\") {
                return PathBuf::from(stripped);
            }
        }
    }
    p
}

pub fn resolve_root_dir(explicit_root: Option<&Path>) -> PathBuf {
    if let Some(p) = explicit_root {
        let resolved = fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
        return normalize_path(resolved);
    }

    if let Some(env_root) = env::var_os("AGY_WP_ROOT_DIR").filter(|v| !v.is_empty()) {
        let p = PathBuf::from(env_root);
        let resolved = fs::canonicalize(&p).unwrap_or(p);
        return normalize_path(resolved);
    }

    if let Ok(cwd) = env::current_dir() {
        for ancestor in cwd.ancestors().take(4) {
            if looks_like_repo_root(ancestor) {
                return normalize_path(ancestor.to_path_buf());
            }
        }
    }

    if let Ok(exe) = env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            for ancestor in exe_dir.ancestors().take(5) {
                if looks_like_repo_root(ancestor) {
                    return normalize_path(ancestor.to_path_buf());
                }
            }
            return normalize_path(exe_dir.to_path_buf());
        }
    }

    normalize_path(env::current_dir().unwrap_or_else(|_| PathBuf::from(".")))
}

pub fn default_install_dir() -> PathBuf {
    if let Some(custom) = env::var_os("AGY_WP_INSTALL_DIR").filter(|v| !v.is_empty()) {
        return normalize_path(PathBuf::from(custom));
    }

    #[cfg(windows)]
    {
        let home = env::var_os("USERPROFILE")
            .filter(|v| !v.is_empty())
            .map(PathBuf::from);
        if let Some(h) = home {
            return normalize_path(h.join(".gemini").join("antigravity").join("agy-wallpaper"));
        }
        let appdata = env::var_os("APPDATA")
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("."));
        normalize_path(appdata.join("Antigravity").join("agy-wallpaper"))
    }
    #[cfg(not(windows))]
    {
        let home = env::var_os("HOME")
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("."));
        normalize_path(home.join(".gemini").join("antigravity").join("agy-wallpaper"))
    }
}

pub fn daemon_binary_name() -> &'static str {
    if cfg!(windows) {
        "agy-wallpaper-daemon.exe"
    } else {
        "agy-wallpaper-daemon"
    }
}

pub fn cli_binary_name() -> &'static str {
    if cfg!(windows) {
        "agy-wallpaper.exe"
    } else {
        "agy-wallpaper"
    }
}

pub fn is_installed_runtime(dir: &Path) -> bool {
    dir.join("dist").join("wallpaper_payload.js").is_file()
        || dir.join("bin").join(daemon_binary_name()).is_file()
}

pub fn resolve_runtime_paths(explicit_root: Option<&Path>) -> AppPaths {
    if explicit_root.is_some()
        || env::var_os("AGY_WP_ROOT_DIR")
            .filter(|v| !v.is_empty())
            .is_some()
    {
        return AppPaths::discover(explicit_root);
    }

    let install_dir = default_install_dir();
    if is_installed_runtime(&install_dir) {
        return AppPaths::discover(Some(&install_dir));
    }

    AppPaths::discover(None)
}

pub fn resolve_daemon_exe() -> PathBuf {
    let daemon_name = daemon_binary_name();

    if let Ok(exe) = env::current_exe() {
        if let Some(dir) = exe.parent() {
            let sibling = dir.join(daemon_name);
            if sibling.is_file() {
                return sibling;
            }
        }
        return exe;
    }

    PathBuf::from(daemon_name)
}

pub fn resolve_daemon_exe_for(paths: &AppPaths) -> PathBuf {
    let installed_bin = paths.root.join("bin").join(daemon_binary_name());
    if installed_bin.is_file() {
        return installed_bin;
    }
    resolve_daemon_exe()
}

pub fn resolve_port_file() -> PathBuf {
    for var in ["ANTIGRAVITY_CDP_PORT_FILE", "AGY_WP_PORT_FILE"] {
        if let Some(custom) = env::var_os(var).filter(|v| !v.is_empty()) {
            return PathBuf::from(custom);
        }
    }

    let candidates = default_port_file_candidates();
    candidates
        .iter()
        .find(|p| p.is_file())
        .cloned()
        .unwrap_or_else(|| {
            candidates
                .into_iter()
                .next()
                .unwrap_or_else(|| PathBuf::from("DevToolsActivePort"))
        })
}

fn default_port_file_candidates() -> Vec<PathBuf> {
    #[cfg(windows)]
    {
        let base = env::var_os("APPDATA")
            .map(PathBuf::from)
            .or_else(|| env::var_os("USERPROFILE").map(|h| PathBuf::from(h).join("AppData").join("Roaming")))
            .unwrap_or_else(|| PathBuf::from("."));
        vec![
            base.join("Antigravity").join("DevToolsActivePort"),
            base.join("antigravity").join("DevToolsActivePort"),
        ]
    }
    #[cfg(target_os = "macos")]
    {
        let home = env::var_os("HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("."));
        let app_support = home.join("Library").join("Application Support");
        vec![
            app_support.join("Antigravity").join("DevToolsActivePort"),
            app_support.join("antigravity").join("DevToolsActivePort"),
        ]
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let xdg = env::var_os("XDG_CONFIG_HOME")
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| {
                env::var_os("HOME")
                    .map(|h| PathBuf::from(h).join(".config"))
                    .unwrap_or_else(|| PathBuf::from(".config"))
            });
        vec![
            xdg.join("Antigravity").join("DevToolsActivePort"),
            xdg.join("antigravity").join("DevToolsActivePort"),
        ]
    }
}

pub fn read_port_info() -> Option<PortInfo> {
    let port_file = resolve_port_file();
    let content = fs::read_to_string(&port_file).ok()?;
    let mut lines = content
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty());
    let port: u16 = lines.next()?.parse().ok()?;
    if port == 0 {
        return None;
    }
    let token = lines.next().unwrap_or("").to_string();
    Some(PortInfo {
        port,
        token,
        port_file,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn discovers_repo_paths() {
        let paths = AppPaths::discover(Some(Path::new(env!("CARGO_MANIFEST_DIR"))));
        assert!(paths.themes_json.is_file());
        assert!(paths.engine_js.is_file());
        assert!(paths.user_media_dir.is_dir());
        assert!(paths.payload_js.ends_with("wallpaper_payload.js"));
        assert!(paths.config_json.ends_with("wallpaper_config.json"));
    }

    #[test]
    fn default_install_dir_lives_under_antigravity() {
        let dir = default_install_dir();
        let s = dir.to_string_lossy().replace('\\', "/").to_lowercase();
        assert!(
            s.ends_with("/antigravity/agy-wallpaper"),
            "Unexpected default install dir: {s}"
        );
    }
}
