<div align="center">

# agy-wallpaper

**Engine hình nền ảnh / video & chủ đề siêu nhẹ cho Antigravity 2.38+**  
*Rust native qua CDP · Không patch `app.asar` · `~1–2 MB` RAM · `0` live blur*

[![Rust](https://img.shields.io/badge/Rust-2021-orange?logo=rust&logoColor=white)](https://www.rust-lang.org/)
[![Antigravity](https://img.shields.io/badge/Antigravity-2.38%2B-6366f1)](#cài-đặt-nhanh)
[![Zero Patch](https://img.shields.io/badge/app.asar-Zero%20Patch-22c55e)](#hiệu-năng--kiến-trúc)
[![RAM](https://img.shields.io/badge/Daemon%20RAM-~1.3--2.5%20MB-0ea5e9)](#hiệu-năng--kiến-trúc)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Tiếng Việt** · **[English](README.en.md)**

</div>

---

> Fork tinh gọn từ [antigravity-custom-theme-mod](https://github.com/furinamikuvn/antigravity-custom-theme-mod) (MIT) — viết lại bằng Rust thuần, cô lập dưới namespace `agy-wp-*`, lược bỏ toàn bộ tính năng dư và tối ưu hiệu năng dựng hình không dùng live blur.

## Tính năng chính

- **Hình nền Ảnh & Video động (`≤ 150 MB`):** Hỗ trợ `JPG`, `PNG`, `WebP`, `AVIF`, `GIF`, `MP4`, `WebM`, `MOV`. Video phát mượt qua `HTTP Range 206`, **tự động gỡ bỏ track âm thanh MP4/MOV** không cần `ffmpeg` (ISO-BMFF in-place), và **tự tạm dừng bằng Win32 `SetWinEventHook`** (debounce `250 ms`) khi thu nhỏ, chuyển Virtual Desktop, mở trang quản lý hoặc bị cửa sổ khác che kín *(vẫn phát khi click Taskbar / chia đôi màn hình)*.
- **Khung bo góc nguyên bản + Ambient Blur không tốn GPU:** Giữ trọn khung inset bo góc `12px` của Antigravity với thanh bên trái, thanh tiêu đề và viền ngoài đồng bộ 100% lớp mờ môi trường pre-baked — **`0` live `backdrop-filter: blur()`**.
- **Tự điều chỉnh tương phản 3 vùng & cô lập trang quản lý:** Chế độ **Đồng bộ màu theo nền** đo độ sáng và độ rối chi tiết theo **3 vùng** (Header / Sidebar / Chat), tự chuyển nền kính **Tối / Sáng**, chuẩn hóa màu nhấn **WCAG AA (`≥ 4.5:1`)** và tự giữ nền tối gốc dễ đọc cho các trang quản lý (**Powertools**, **Plugin**, **Tự động hóa**, **Cài đặt**).
- **Chủ đề & Khung nhập liệu gọn nhẹ:** 4 preset thuần CSS (`Midnight Obsidian`, `Aurora Violet`, `Warm Amber`, `Daylight Crystal`), 3 kiểu khung nhập (**Mặc định**, **Kính trong**, **Liquid Glass**), thanh trượt **Độ sáng nền (`0–100%`)** và **Độ mờ khung chat (`0–100%`)** cập nhật tức thì qua biến CSS (`0` re-parse `<style>`).
- **Wallpaper Studio trực quan (VI / EN):** Mở nhanh bằng nút icon trên thanh tiêu đề (bên trái `⋮`), kéo-thả ảnh/video vào thư viện hợp nhất với poster video nét `560px` & hover preview mượt (phản chiếu canvas `0` decoder phụ cho video đang phát), công tắc **Bật / Tắt Mod** tức thì, xuất/nhập cấu hình JSON.

## Cài đặt nhanh

> **Yêu cầu:** Antigravity 2.38+ và [Rust toolchain](https://rustup.rs/) để biên dịch (sau khi cài xong, bản chạy nền không cần Node.js hay Python).

### Cài bằng AI Agent (1 câu lệnh)
Gửi cho Antigravity / Claude / Codex:

> *"Clone `https://github.com/hwngnguyxn7k/agy-wallpaper`, build release bằng Cargo, chạy `scripts/install-win.ps1` (hoặc `scripts/install-unix.sh install` trên macOS/Linux) rồi kiểm tra bằng `agy-wallpaper verify`."*

### Windows (PowerShell)
```powershell
git clone https://github.com/hwngnguyxn7k/agy-wallpaper.git
cd agy-wallpaper
.\scripts\install-win.ps1
```
> Hoặc chạy **`.\agy-wallpaper.bat`** để mở menu tương tác. Chạy quyền **Administrator** để đăng ký Windows Task Scheduler (`AgyWallpaperDaemon`); quyền thường tự fallback sang `Startup`.

### macOS / Linux
```bash
git clone https://github.com/hwngnguyxn7k/agy-wallpaper.git
cd agy-wallpaper
./scripts/install-unix.sh install
```

Sau khi cài, toàn bộ runtime nằm độc lập tại **`~/.gemini/antigravity/agy-wallpaper/`** (binary, payload, cấu hình và media) — bạn có thể dời hoặc xóa thư mục mã nguồn mà mod vẫn hoạt động bình thường.

## Sử dụng

1. Bấm biểu tượng **Wallpaper** ở góc phải thanh tiêu đề Antigravity (bên trái nút **`⋮`**).
2. Chọn **Tải lên** hoặc **kéo-thả** ảnh/video trực tiếp vào cửa sổ Studio.
3. Tinh chỉnh **Độ sáng nền**, **Độ mờ khung chat**, bật **Đồng bộ màu theo nền** (hoặc chọn preset) và kiểu **Khung nhập**.
4. Dùng công tắc ở header Studio để **Bật / Tắt Mod** tạm thời bất cứ lúc nào.

## Hiệu năng & Kiến trúc

Mod chạy qua 2 lớp tách biệt hoàn toàn khỏi `app.asar`: **Daemon Rust** (`agy-wallpaper-daemon`) gắn vào Antigravity qua CDP cục bộ, tự nén payload bằng bộ lexer-compactor thuần Rust (`compact_js`) + phục vụ media/Studio nạp lười qua `127.0.0.1:47829` (xác thực ghi bằng `X-Agy-Wp-Token` 128-bit CSPRNG + `Origin`), và **Runtime Engine** (`wallpaper_payload.js` + `studio.js` lazy-load, đồng bộ thẻ chat theo `requestIdleCallback`).

Số liệu đo trực tiếp trên Windows với Antigravity đang chạy nền video `1080p` (`27/27` test `cargo test --release` & `agy-wallpaper verify` PASS):

| Hạng mục | Bản cũ (Node/Python) | Rust gốc (`upstream`) | `agy-wallpaper` |
| :--- | :--- | :--- | :--- |
| **Working Set RAM daemon** | `63.06 MB` | `1.62 – 1.64 MB` | **`1.30 – 2.45 MB`** |
| **CPU daemon khi đứng yên** | — | — | **`0.000%`** *(Win32 `SetWinEventHook`)* |
| **Payload (`dist/*.js`)** | `1,744.2 KB` | `278.6 KB` | **`73.4 KB`** + **`44.1 KB`** Studio *(lazy)* |
| **`<style>` active** | `53,020 B` | `22,610 B` | **`23.3 KB`** *(`0` re-parse khi kéo slider)* |
| **Khung hình UI / Kéo slider** | — | — | **`143.8 FPS`** (`0` jank) · **`0.120 ms`** |
| **Live `backdrop-filter: blur()` & `:has()`** | `1` / `7` | `0` / `0` | **`0` / `0`** |

## Lệnh CLI & Cấu hình

| Lệnh | Tác dụng |
| :--- | :--- |
| `agy-wallpaper install [--no-startup] [--in-place]` | Build, cài runtime vào `~/.gemini/antigravity/agy-wallpaper/` và khởi chạy daemon |
| `agy-wallpaper uninstall [--purge]` | Gỡ tự khởi động, dừng daemon và khôi phục UI gốc (`--purge` xóa luôn cấu hình & media) |
| `agy-wallpaper status` / `verify` | Xem trạng thái daemon, RAM, cổng CDP và kiểm tra live trên cửa sổ Antigravity |
| `agy-wallpaper start` / `stop` / `build` | Khởi chạy, dừng daemon hoặc biên dịch lại `dist/*.js` (tự hot-reload) |

**Biến môi trường tùy chọn:** `AGY_WP_INSTALL_DIR` (thư mục runtime), `AGY_WP_CONFIG_PATH` (file JSON cấu hình), `AGY_WP_MEDIA_PORT` (mặc định `47829`), `ANTIGRAVITY_CDP_PORT_FILE` (đường dẫn `DevToolsActivePort`).

## Khắc phục sự cố

- **Không thấy icon Wallpaper:** Chạy `agy-wallpaper status` và `agy-wallpaper verify`. Nếu thiếu cờ CDP, chạy lại `agy-wallpaper install` rồi mở lại Antigravity từ shortcut.
- **Không tải được media:** Kiểm tra daemon đang chạy (`agy-wallpaper status`) và tệp không vượt quá `150 MB`.
- **Về giao diện gốc hoàn toàn:** Chạy `agy-wallpaper uninstall` (hoặc gạt tắt nút **Mod** trong Studio).

## Giấy phép

Phát hành theo giấy phép **MIT** — xem [LICENSE](LICENSE).
