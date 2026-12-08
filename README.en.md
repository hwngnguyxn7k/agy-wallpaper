<div align="center">

# agy-wallpaper

**Ultra-low-RAM live/static wallpaper & theme engine for Antigravity 2.38+**  
*Native Rust CDP Daemon · Zero `app.asar` patching · `~1–2 MB` RAM · `0` live blur*

[![Rust](https://img.shields.io/badge/Rust-2021-orange?logo=rust&logoColor=white)](https://www.rust-lang.org/)
[![Antigravity](https://img.shields.io/badge/Antigravity-2.38%2B-6366f1)](#quick-start)
[![Zero Patch](https://img.shields.io/badge/app.asar-Zero%20Patch-22c55e)](#performance--architecture)
[![RAM](https://img.shields.io/badge/Daemon%20RAM-~1.3--2.5%20MB-0ea5e9)](#performance--architecture)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**[Tiếng Việt](README.md)** · **English**

</div>

---

> Lean fork of [antigravity-custom-theme-mod](https://github.com/furinamikuvn/antigravity-custom-theme-mod) (MIT) — rebuilt in native Rust, isolated under the `agy-wp-*` namespace, pruned to the essentials, and engineered for zero-live-blur rendering.

## Key Features

- **Live & Static Wallpapers (`≤ 150 MB`):** Supports `JPG`, `PNG`, `WebP`, `AVIF`, `GIF`, `MP4`, `WebM`, and `MOV`. Videos stream over `HTTP Range 206`, **automatically strip MP4/MOV audio tracks in pure Rust** (lossless ISO-BMFF in-place, no `ffmpeg` needed), and **auto-pause via Win32 `SetWinEventHook`** (`250 ms` debounce) when minimized, moved to another Virtual Desktop, viewing management pages, or fully occluded *(keeps playing on Taskbar clicks or split-screen)*.
- **Native Inset Rounded Frame + Zero-GPU Ambient Blur:** Preserves Antigravity's native `12px` rounded inset frame with seamless color-synced pre-baked ambient blur across the sidebar, titlebar, and outer chrome gutter — **`0` live `backdrop-filter: blur()`**.
- **3-Zone Adaptive Contrast & Management Page Isolation:** **Sync with Wallpaper** measures luminance and detail clutter across **3 independent zones** (Header / Sidebar / Chat), automatically switches **Dark / Light** glass, enforces **WCAG AA (`≥ 4.5:1`)** accents, and keeps native dark opaque surfaces on management pages (**Powertools**, **Plugins**, **Automations**, **Settings**).
- **Themes & Composer Styles:** 4 pure-CSS presets (`Midnight Obsidian`, `Aurora Violet`, `Warm Amber`, `Daylight Crystal`), 3 composer styles (**Default**, **Glass**, **Liquid Glass**), plus instant **Background Brightness (`0–100%`)** and **Chat Blur (`0–100%`)** sliders driven by lightweight CSS variables (`0` `<style>` reparses).
- **Bilingual Wallpaper Studio (EN / VI):** Accessible from the titlebar icon (left of `⋮`) with a unified drag-and-drop media library, crisp `560px` video posters + zero-extra-decoder live canvas hover preview for the active video, instant **Mod ON / OFF** toggle, and JSON config import/export.

## Quick Start

> **Requirements:** Antigravity 2.38+ and the [Rust toolchain](https://rustup.rs/) to compile (once installed, the background runtime needs neither Node.js nor Python).

### One-Shot Install via AI Agent
Send this prompt to Antigravity / Claude / Codex:

> *"Clone `https://github.com/hwngnguyxn7k/agy-wallpaper`, build release binaries with Cargo, run `scripts/install-win.ps1` (or `scripts/install-unix.sh install` on macOS/Linux), and verify with `agy-wallpaper verify`."*

### Windows (PowerShell)
```powershell
git clone https://github.com/hwngnguyxn7k/agy-wallpaper.git
cd agy-wallpaper
.\scripts\install-win.ps1
```
> Or launch **`.\agy-wallpaper.bat`** for an interactive menu. Running elevated (**Administrator**) registers the `AgyWallpaperDaemon` Scheduled Task; standard installs fall back to a Startup shortcut.

### macOS / Linux
```bash
git clone https://github.com/hwngnguyxn7k/agy-wallpaper.git
cd agy-wallpaper
./scripts/install-unix.sh install
```

Installed runtimes live independently in **`~/.gemini/antigravity/agy-wallpaper/`** (binaries, payloads, config, and media) — you can move or delete the source repository afterward.

## Usage

1. Click the **Wallpaper** icon in the top-right titlebar of Antigravity (left of **`⋮`**).
2. Click **Upload** or **drag & drop** images/videos directly onto Wallpaper Studio.
3. Adjust **Background Brightness**, **Chat Blur**, toggle **Sync with Wallpaper** (or pick a preset), and select your **Composer** style.
4. Use the header **Mod ON / OFF** switch anytime to toggle effects without uninstalling.

## Performance & Architecture

Two decoupled layers keep `app.asar` untouched: a **Native Rust Daemon** (`agy-wallpaper-daemon`) that attaches over local CDP, compacts JS via a pure-Rust token-aware compactor (`compact_js`), and serves media/lazy Studio via `127.0.0.1:47829` (writes guarded by a 128-bit CSPRNG `X-Agy-Wp-Token` + `Origin`), and a lean **Runtime Engine** (`wallpaper_payload.js` + lazy `studio.js`, with `requestIdleCallback`-scheduled chat card sync).

Measured live on Windows against an Antigravity window playing a `1080p` video wallpaper (`27/27` `cargo test --release` & live `agy-wallpaper verify` PASS):

| Metric | Legacy (Node/Python) | Upstream Rust | `agy-wallpaper` |
| :--- | :--- | :--- | :--- |
| **Daemon Working Set RAM** | `63.06 MB` | `1.62 – 1.64 MB` | **`1.30 – 2.45 MB`** |
| **Daemon idle CPU** | — | — | **`0.000%`** *(Win32 `SetWinEventHook`)* |
| **Payload (`dist/*.js`)** | `1,744.2 KB` | `278.6 KB` | **`73.4 KB`** + **`44.1 KB`** Studio *(lazy)* |
| **Active `<style>`** | `53,020 B` | `22,610 B` | **`23.3 KB`** *(`0` slider reparses)* |
| **UI Framerate / Slider Drag** | — | — | **`143.8 FPS`** (`0` jank) · **`0.120 ms`** |
| **Live `backdrop-filter: blur()` & `:has()`** | `1` / `7` | `0` / `0` | **`0` / `0`** |

## CLI & Configuration

| Command | Description |
| :--- | :--- |
| `agy-wallpaper install [--no-startup] [--in-place]` | Build, stage runtime into `~/.gemini/antigravity/agy-wallpaper/`, and start daemon |
| `agy-wallpaper uninstall [--purge]` | Remove auto-start, stop daemon, and restore native UI (`--purge` also deletes config & media) |
| `agy-wallpaper status` / `verify` | Inspect daemon PID/RAM/CDP port and run live DOM/CSS verification |
| `agy-wallpaper start` / `stop` / `build` | Start/stop daemon or rebuild `dist/*.js` (auto hot-reloads attached windows) |

**Optional environment variables:** `AGY_WP_INSTALL_DIR` (runtime directory), `AGY_WP_CONFIG_PATH` (config JSON path), `AGY_WP_MEDIA_PORT` (default `47829`), `ANTIGRAVITY_CDP_PORT_FILE` (custom `DevToolsActivePort` path).

## Troubleshooting

- **Wallpaper icon missing:** Run `agy-wallpaper status` and `agy-wallpaper verify`. If CDP is disabled, re-run `agy-wallpaper install` and relaunch Antigravity via its shortcut.
- **Uploads not saving:** Ensure the daemon is running (`agy-wallpaper status`) and the file is `≤ 150 MB`.
- **Revert completely:** Run `agy-wallpaper uninstall` (or switch **Mod OFF** in Studio).

## License

Released under the **MIT License** — see [LICENSE](LICENSE).
