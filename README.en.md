<div align="center">

# agy-wallpaper

**Ultra-low-RAM live/static wallpaper & theme engine for Antigravity 2.38+**  
*Native Rust CDP Daemon · Zero `app.asar` patching · `0.89–1.21 MB` RAM · `0` live blur*

[![Rust](https://img.shields.io/badge/Rust-2021-orange?logo=rust&logoColor=white)](https://www.rust-lang.org/)
[![Antigravity](https://img.shields.io/badge/Antigravity-2.38%2B-6366f1)](#quick-start)
[![Zero Patch](https://img.shields.io/badge/app.asar-Zero%20Patch-22c55e)](#architecture)
[![RAM](https://img.shields.io/badge/Daemon%20RAM-0.89--1.21%20MB-0ea5e9)](#performance-benchmarks)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**[Tiếng Việt](README.md)** · **English**

</div>

---

> Forked from [antigravity-custom-theme-mod](https://github.com/furinamikuvn/antigravity-custom-theme-mod) (MIT License) — pruned to the essentials, UI-refined, optimized for zero-live-blur rendering, and fully isolated under the `agy-wp-*` namespace.

## Table of Contents

- [Architecture](#architecture)
- [Key Features](#key-features)
- [Performance & Security Invariants](#performance--security-invariants)
- [Performance Benchmarks](#performance-benchmarks)
- [Requirements](#requirements)
- [Quick Start](#quick-start)
- [Using Wallpaper Studio](#using-wallpaper-studio)
- [CLI Reference](#cli-reference)
- [Configuration & Environment Variables](#configuration--environment-variables)
- [Troubleshooting](#troubleshooting)
- [License](#license)

---

## Architecture

`agy-wallpaper` uses a decoupled two-layer architecture so Antigravity updates never break the installation and `app.asar` is never modified:

```text
Antigravity UI (Chromium/Electron)
  ▲  │
  │  ├── Local CDP (DevToolsActivePort) ───▶ ~/.gemini/antigravity/agy-wallpaper/
  │  │     • bin/agy-wallpaper-daemon (Rust, ~0.9–1.2 MB RAM)
  │  │     • dist/wallpaper_payload.js (~86 KB) with automatic hot-reload
  │  │     • Persists config atomically to wallpaper_config.json via agyWpSaveConfig
  │  │
  │  └── Loopback HTTP 127.0.0.1:47829 ◀───┴── Media Server (std::net::TcpListener)
  │        • Single-buffer 64 KiB streaming + HTTP Range 206 from themes/user_media/
  │        • Lazy-loads dist/studio.js (~36 KB) on demand when opening Wallpaper Studio
  │        • Guards POST /upload & POST /delete_media with 128-bit X-Agy-Wp-Token + Origin
```

1. **Rust Background Daemon & HTTP Media Server (`src/daemon.rs`, `src/media.rs`, `agy-wallpaper-daemon`):**
   - Compiled natively (`windows_subsystem = "windows"` on Windows for silent background execution) with zero Node.js or Python runtime dependencies.
   - Auto-discovers `DevToolsActivePort` with adaptive polling (`1.5s` while waiting → `3.0s` once attached), attaches only to valid Antigravity UI pages (`https://127.0.0.1:*`, `workbench`, `launchpad`), and ignores local dev servers.
   - Watches `dist/wallpaper_payload.js` by `(modified, len)` for instant hot-reload; streams media via direct single-buffer 64 KiB reads with automatic working-set trimming after large streams, streaming MD5 deduplication, and a `150 MB` upload cap.
2. **Runtime UI Engine (`engine/core.js`) & Lazy Studio Modal (`engine/studio.js`):**
   - `agy-wallpaper build` bundles `themes/themes.json` + `engine/core.js` into `dist/wallpaper_payload.js` (`~86 KB`) and emits `dist/studio.js` (`~36 KB`) separately for on-demand loading; if installed to `~/.gemini/antigravity/agy-wallpaper/`, `build` auto-syncs the payloads for instant hot-reload.
   - `agy-wallpaper install` stages binaries, payloads, config, and media into **`~/.gemini/antigravity/agy-wallpaper/`**, keeping the source repository completely decoupled — you can move or delete the source repo after installing.
   - Outer chrome blur (sidebar, titlebar, dropdown menus) is **pre-baked** on a lean `384px` offscreen `<canvas>` and served via LRU-managed `blob:` URLs — zero live GPU blur passes; `applyConfig()` compacts CSS with diff caching to skip redundant Blink stylesheet reparses, and DOM observers batch reads/writes with O(1) fast-paths to avoid layout thrashing.

---

## Key Features

| Area | Details |
| :--- | :--- |
| **Live & Static Wallpapers** | Supports `JPG`, `PNG`, `WebP`, `AVIF`, `GIF` and `MP4`, `WebM`, `MOV` (up to `150 MB`). Videos play at their native framerate via hardware decoding over `HTTP Range 206`, automatically pausing when minimized, moved to another Virtual Desktop, or fully occluded by other windows *(keeps playing when clicking the Taskbar or side-by-side)*. |
| **Seamless Chat Cover + Ambient Blur** | Wallpapers fill the chat viewport seamlessly (`object-fit: cover`), while the outer shell (sidebar, titlebar, dropdown menus) automatically blends with a pre-baked `14px` ambient blur derived from the active wallpaper. |
| **Unified Media Library** | Upload via native file picker or drag-and-drop anywhere in the Studio modal (large images auto-optimize to WebP `≤ 2560px`). Images and videos live side-by-side in one library with 1-click switching and per-item deletion from disk. |
| **Theme & Auto-Color Sync** | 4 pure-CSS presets (`Midnight Obsidian`, `Aurora Violet`, `Warm Amber`, `Daylight Crystal`) unifying glass surfaces, chat bubbles, and composer styling — plus **Sync with Wallpaper** featuring **3-zone luminance & detail-clutter adaptive glass** (Header / Sidebar / Chat), auto **Dark / Light** glass switching, and **WCAG AA (`≥ 4.5:1`)** accent contrast enforcement. |
| **3 Composer Frame Styles** | **Default** (clean native look) · **Glass** (translucent theme-matched glass) · **Liquid Glass** (luminous specular rim & sheen with `0` live blur). |
| **Quick Controls & Bilingual UI** | Compact **Wallpaper** icon button in the top titlebar (left of `⋮`), instant master **Mod ON / OFF** toggle in the Studio header, **Background Brightness (`0–100%`)** and **Chat Blur (`0–100%`)** sliders, JSON import/export, and **VI / EN** UI. |

---

## Performance & Security Invariants

Verified automatically by `cargo test --release` (24 unit + integration tests) and live `agy-wallpaper verify`:

- **`0` live `backdrop-filter: blur()`** — prevents compositor stutter during long chat scrolling and streaming output.
- **`0` `:has()` and `0` `:is()` selectors** in generated CSS — keeps style recalculation fast.
- **Compact payload (`< 90 KB`, currently `87.1 KB` + `36.3 KB` lazy Studio)** — builds in `1 ms` and hot-reloads cleanly.
- **GPU & DOM runtime hygiene:** Isolates the background layer with `contain: strict`, pauses video decoding via native Windows Z-order occlusion detection, compacts CSS with diff caching in `applyConfig()`, and batches DOM reads/writes with O(1) fast-paths to avoid layout thrashing.
- **Loopback write authentication:** `POST /upload` and `POST /delete_media` require a per-session 128-bit OS CSPRNG `X-Agy-Wp-Token` (constant-time verified) plus loopback/app `Origin` validation, along with strict path traversal protection (`..`, `%2e%2e`).
- **Namespace isolation:** All DOM IDs, CSS variables, storage keys, CDP bindings, and auto-start tasks are scoped under `agy-wp-*`.

---

## Performance Benchmarks

Measured directly on Windows against a live Antigravity window playing a `1080p` video wallpaper (`agy-wallpaper status`, `agy-wallpaper verify`, and live CDP telemetry), compared alongside published figures from [antigravity-custom-theme-mod](https://github.com/furinamikuvn/antigravity-custom-theme-mod):

| Metric | Legacy (Node / Python) | Upstream Rust (`antigravity-custom-theme-mod`) | `agy-wallpaper` | Improvement |
| :--- | :--- | :--- | :--- | :--- |
| **Daemon Working Set RAM** | `63.06 MB` | `1.62 – 1.64 MB` | **`0.89 – 1.21 MB`** *(idle / streaming 1080p)* | **26–45%** lower vs upstream (**~52–70×** vs legacy) |
| **Daemon Private Memory** | `86.42 MB` | `0.95 – 1.34 MB` *(MSVC)* | **`2.62 MB`** *(MinGW GNU)* | **~33×** lower vs legacy |
| **Daemon live CPU** | — | — | **`0.000%`** *(2.1s sample, adaptive 3s poll)* | Virtually zero |
| **Payload size (`dist/*.js`)** | `1,744.2 KB` | `278.6 KB` | **`87.1 KB`** + **`36.3 KB`** Studio *(lazy)* | **3.2×** smaller than upstream (**20.0×** vs legacy) |
| **Payload build time** | Python + Pillow | `1 ms` | **`1 ms`** | Instant |
| **Active `<style>` (`styleBytes`)** | `53,020 bytes` | `22,610 bytes` | **`22,203 bytes`** *(compact + diff cache, + `319 B` metrics)* | **58.1%** smaller vs legacy |
| **Runtime `applyConfig()` latency** | — | — | **`0.22 ms`** *(20-run avg · `4` injected top DOM nodes)* | Ultra-fast sub-0.3 ms |
| **Bundled repo media assets** | `~25 MB` | `~25 MB` | **`0 B`** | **100%** removed |
| **Global CSS `:has()` / `:is()`** | `7` rules | `0` | **`0`** | **100%** eliminated |
| **Live `backdrop-filter: blur()`** | `1` (`blur(10px)`) | `0` | **`0`** | **100%** eliminated |

---

## Requirements

- **Antigravity 2.38+** running with local CDP enabled (`DevToolsActivePort`; `agy-wallpaper install` automatically adds `--remote-debugging-port=0` to shortcuts if missing).
- **[Rust toolchain](https://rustup.rs/) (`cargo` / `rustc`)** to compile from source. Once built, the release binaries in `target/release/` run completely standalone without Node.js or Python.

---

## Quick Start

### One-Shot Install via AI Agent (Antigravity / Claude / Codex)
Paste this repo link into your coding agent with:

> *"Clone `https://github.com/hwngnguyxn7k/agy-wallpaper`, build release binaries with Cargo, run `scripts/install-win.ps1` (or `scripts/install-unix.sh install` on macOS/Linux), and verify with `agy-wallpaper verify`."*

Once installed, the standalone runtime lives in **`~/.gemini/antigravity/agy-wallpaper/`** — you can safely move or delete the cloned source folder afterward.

### Windows (PowerShell)
```powershell
git clone https://github.com/hwngnguyxn7k/agy-wallpaper.git
cd agy-wallpaper

# 1. Build release binaries & install runtime to %USERPROFILE%\.gemini\antigravity\agy-wallpaper\
.\scripts\install-win.ps1

# 2. Verify status & live CDP injection
.\target\release\agy-wallpaper.exe status
.\target\release\agy-wallpaper.exe verify
```

> You can also run **`.\agy-wallpaper.bat`** for an interactive menu. Running in an elevated (**Administrator**) PowerShell registers the `AgyWallpaperDaemon` Windows Scheduled Task; non-admin installs automatically fall back to a Startup shortcut.

### macOS / Linux
```bash
git clone https://github.com/hwngnguyxn7k/agy-wallpaper.git
cd agy-wallpaper

./scripts/install-unix.sh install
./target/release/agy-wallpaper verify
```

---

## Using Wallpaper Studio

1. Open **Antigravity** — click the **Wallpaper** icon button in the top titlebar, directly to the left of **`⋮`**.
2. Inside **Wallpaper Studio**:
   - Click **Upload Image / Video** or **drag & drop** any supported file onto the modal to add it to the unified **Wallpaper Library**.
   - Adjust **Background Brightness (`0–100%`)** (lowers overall window wallpaper brightness toward black) and **Chat Blur (`0–100%`)** (progressively blurs the chat background up to match the sidebar & header).
   - Enable **Sync with Wallpaper** to automatically match UI colors to your active image/video, or pick one of the 4 built-in presets.
   - Choose your composer frame style: **Default**, **Glass**, or **Liquid Glass**.
   - Flip the **Mod ON / OFF** switch in the header anytime to temporarily revert to native Antigravity styling without uninstalling.

---

## CLI Reference

| Command | Description |
| :--- | :--- |
| `agy-wallpaper build` | Compile `themes/themes.json` + `engine/core.js` → `dist/wallpaper_payload.js` & `dist/studio.js` |
| `agy-wallpaper start` | Launch background daemon (`agy-wallpaper-daemon`) silently |
| `agy-wallpaper stop` | Stop the running daemon |
| `agy-wallpaper status` | Show daemon PID, RAM working set, payload status, and CDP port |
| `agy-wallpaper verify` | Live CDP check (`wallpaperActive`, `0` live blur, `0` `:has()`, Studio trigger) |
| `agy-wallpaper themes` | List built-in pure-CSS presets |
| `agy-wallpaper install [--no-startup] [--watch-themes] [--in-place]` | Build & install runtime into `~/.gemini/antigravity/agy-wallpaper/`, register auto-start, and start daemon |
| `agy-wallpaper uninstall [--purge]` | Remove auto-start, stop daemon, delete installed binaries/payloads, and restore native UI (`--purge` also deletes config & media) |

---

## Configuration & Environment Variables

User settings and uploaded media live in **`~/.gemini/antigravity/agy-wallpaper/`** (`wallpaper_config.json` & `themes/user_media/`, preserved across upgrades; also exportable/importable via **Export JSON / Import JSON** in Studio).

| Variable | Default | Description |
| :--- | :--- | :--- |
| `AGY_WP_INSTALL_DIR` | `~/.gemini/antigravity/agy-wallpaper` | Override installed runtime directory |
| `AGY_WP_CONFIG_PATH` | `<install_dir>/wallpaper_config.json` | Override JSON config file path |
| `AGY_WP_MEDIA_PORT` | `47829` | Preferred loopback HTTP media port (falls back to an ephemeral port if busy) |
| `ANTIGRAVITY_CDP_PORT_FILE` | *(auto-detected)* | Override `DevToolsActivePort` path (alias: `AGY_WP_PORT_FILE`) |

---

## Troubleshooting

- **Wallpaper icon not visible in the titlebar:** Run `agy-wallpaper status` and `agy-wallpaper verify` to confirm the daemon and CDP port are active. If Antigravity launched without CDP, re-run `agy-wallpaper install` and relaunch Antigravity via its shortcut.
- **Uploads fail to persist:** Confirm `agy-wallpaper-daemon` is running (`agy-wallpaper status`) so the loopback media server (`127.0.0.1:47829`) is reachable, and verify file size is `≤ 150 MB`.
- **Restore native UI completely:** Run `agy-wallpaper uninstall` (or flip **Mod OFF** in Studio to disable temporarily).

---

## License

Released under the **MIT License** — see [LICENSE](LICENSE).  
Forked from [antigravity-custom-theme-mod](https://github.com/furinamikuvn/antigravity-custom-theme-mod).
