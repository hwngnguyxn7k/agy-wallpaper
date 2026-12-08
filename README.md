<div align="center">

# agy-wallpaper

**Engine hình nền tĩnh / động & chủ đề siêu nhẹ cho Antigravity 2.38+**  
*Viết bằng Rust native qua CDP · Không patch `app.asar` · `0.89–1.21 MB` RAM · `0` live blur*

[![Rust](https://img.shields.io/badge/Rust-2021-orange?logo=rust&logoColor=white)](https://www.rust-lang.org/)
[![Antigravity](https://img.shields.io/badge/Antigravity-2.38%2B-6366f1)](#cài-đặt-nhanh)
[![Zero Patch](https://img.shields.io/badge/app.asar-Zero%20Patch-22c55e)](#kiến-trúc-hệ-thống)
[![RAM](https://img.shields.io/badge/Daemon%20RAM-0.89--1.21%20MB-0ea5e9)](#đối-chứng-hiệu-năng-thực-tế)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Tiếng Việt** · **[English](README.en.md)**

</div>

---

> Fork từ [antigravity-custom-theme-mod](https://github.com/furinamikuvn/antigravity-custom-theme-mod) (giấy phép MIT) — lược bỏ toàn bộ phần nặng/dư thừa, viết lại trải nghiệm Studio gọn nhẹ, tối ưu luồng dựng hình không live blur và cô lập hoàn toàn dưới namespace `agy-wp-*`.

## Mục lục

- [Kiến trúc hệ thống](#kiến-trúc-hệ-thống)
- [Tính năng chính](#tính-năng-chính)
- [Đảm bảo hiệu năng & bảo mật](#đảm-bảo-hiệu-năng--bảo-mật)
- [Đối chứng hiệu năng thực tế](#đối-chứng-hiệu-năng-thực-tế)
- [Yêu cầu hệ thống](#yêu-cầu-hệ-thống)
- [Cài đặt nhanh](#cài-đặt-nhanh)
- [Hướng dẫn sử dụng Wallpaper Studio](#hướng-dẫn-sử-dụng-wallpaper-studio)
- [Danh sách lệnh CLI](#danh-sách-lệnh-cli)
- [Cấu hình & biến môi trường](#cấu-hình--biến-môi-trường)
- [Khắc phục sự cố](#khắc-phục-sự-cố)
- [Giấy phép](#giấy-phép)

---

## Kiến trúc hệ thống

Hệ thống tách làm hai lớp gọn nhẹ để bền vững qua các bản cập nhật Antigravity mà **không chỉnh sửa `app.asar`**:

```text
Antigravity UI (Chromium/Electron)
  ▲  │
  │  ├── CDP cục bộ (DevToolsActivePort) ──▶ ~/.gemini/antigravity/agy-wallpaper/
  │  │     • bin/agy-wallpaper-daemon (Rust, ~0.9–1.2 MB RAM)
  │  │     • dist/wallpaper_payload.js (~86 KB), tự hot-reload khi build lại
  │  │     • Lưu cấu hình atomic vào wallpaper_config.json qua binding agyWpSaveConfig
  │  │
  │  └── HTTP Loopback 127.0.0.1:47829 ◀───┴── Media Server (std::net::TcpListener)
  │        • Stream ảnh/video 64 KiB đơn đệm + HTTP Range 206 từ themes/user_media/
  │        • Nạp lười dist/studio.js (~36 KB) khi mở bảng cài đặt
  │        • Bảo vệ POST /upload & POST /delete_media bằng X-Agy-Wp-Token (128-bit) + Origin
```

1. **Daemon nền & HTTP Media Server Rust (`src/daemon.rs`, `src/media.rs`, `agy-wallpaper-daemon`):**
   - Biên dịch native (`windows_subsystem = "windows"` trên Windows nên chạy ngầm không cửa sổ console), không phụ thuộc Node.js hay Python lúc vận hành.
   - Tự động dò `DevToolsActivePort` theo chu kỳ thích ứng (`1.5s` khi chờ app → `3.0s` khi đã gắn ổn định), chỉ gắn vào trang giao diện Antigravity hợp lệ (`https://127.0.0.1:*`, `workbench`, `launchpad`) và bỏ qua dev server cục bộ.
   - Theo dõi `dist/wallpaper_payload.js` theo cặp `(modified, len)` để hot-reload tức thì; phục vụ media bằng streaming 64 KiB trực tiếp không đệm kép, tự trim RAM sau stream lớn, chống trùng MD5 và giới hạn tải lên `150 MB`.
2. **Engine giao diện runtime (`engine/core.js`) & Studio nạp lười (`engine/studio.js`):**
   - `agy-wallpaper build` đóng gói `themes/themes.json` + `engine/core.js` thành `dist/wallpaper_payload.js` (`~86 KB`) và xuất riêng `dist/studio.js` (`~36 KB`) để chỉ nạp khi người dùng bấm mở Studio; nếu đã cài vào `~/.gemini/antigravity/agy-wallpaper/`, lệnh `build` tự đồng bộ payload sang đó để hot-reload tức thì.
   - `agy-wallpaper install` tách sạch thư mục runtime cài đặt sang **`~/.gemini/antigravity/agy-wallpaper/`** (`bin/`, `dist/`, `themes/user_media/`, `wallpaper_config.json`) — sau khi cài xong bạn có thể dời hoặc xóa thư mục mã nguồn mà mod vẫn chạy bình thường.
   - Toàn bộ hiệu ứng mờ vùng ngoài khung chat (sidebar, thanh tiêu đề, menu dropdown) được dựng sẵn (**pre-baked ambient blur** trên offscreen `<canvas>` `384px`) quản lý bằng `blob:` URL có LRU revoke; runtime `applyConfig()` nén gọn CSS & cache diff để bỏ qua reparse stylesheet thừa, đồng thời tách pha đọc/ghi DOM để triệt tiêu layout thrashing.

---

## Tính năng chính

| Nhóm | Chi tiết |
| :--- | :--- |
| **Hình nền Ảnh & Video động** | Hỗ trợ `JPG`, `PNG`, `WebP`, `AVIF`, `GIF` và `MP4`, `WebM`, `MOV` (tối đa `150 MB`). Video phát đúng FPS gốc bằng bộ giải mã phần cứng qua `HTTP Range 206`, tự tạm dừng thông minh khi cửa sổ bị thu nhỏ, chuyển Virtual Desktop hoặc bị ứng dụng khác che kín hoàn toàn *(vẫn phát bình thường khi click Taskbar / chia đôi màn hình)*. |
| **Phủ kín khung Chat + Ambient Blur** | Nền phủ kín liền mạch (`object-fit: cover`) bên trong khung chat; vùng giao diện bên ngoài (sidebar, thanh tiêu đề, hộp menu thả xuống) tự động lấy lớp nền mờ môi trường pre-baked (`14px`) khớp tông màu nền. |
| **Thư viện Ảnh & Video hợp nhất** | Tải tệp bằng file picker hoặc kéo-thả thẳng vào bất kỳ vị trí nào trong Studio (tự nén ảnh lớn về WebP `≤ 2560px`). Ảnh và video hiển thị chung một lưới duy nhất, chuyển đổi 1 click và xóa trực tiếp từng mục khỏi ổ cứng. |
| **Chủ đề & Đồng bộ màu tự động** | 4 preset thuần CSS tối/sáng (`Midnight Obsidian`, `Aurora Violet`, `Warm Amber`, `Daylight Crystal`) thống nhất bảng màu kính, bong bóng chat và khung nhập liệu — đi kèm chế độ **Đồng bộ màu theo nền** tự đo độ sáng & độ rối chi tiết theo **3 vùng độc lập** (Header / Sidebar / Chat), tự chuyển nền kính **Tối / Sáng** và chuẩn hóa màu nhấn đạt tương phản **WCAG AA (`≥ 4.5:1`)**. |
| **3 kiểu khung nhập liệu** | **Mặc định** (gọn gàng tự nhiên) · **Kính trong** (trong suốt khớp màu chủ đề) · **Liquid Glass** (viền phản sáng ánh nổi mềm mại, `0` live blur). |
| **Điều khiển nhanh & Song ngữ** | Nút icon **Wallpaper** nằm gọn trên thanh tiêu đề (bên trái dấu `⋮`), công tắc **Bật / Tắt Mod** tức thì ngay header Studio, hai thanh chỉnh **Độ sáng nền (`0–100%`)** và **Độ mờ khung chat (`0–100%`)**, xuất/nhập cấu hình JSON, giao diện **VI / EN**. |

---

## Đảm bảo hiệu năng & bảo mật

Các ràng buộc kỹ thuật được kiểm tra tự động bằng bộ `cargo test --release` (24 test) và lệnh `agy-wallpaper verify`:

- **`0` live `backdrop-filter: blur()`** — tránh nghẽn GPU compositor khi cuộn hội thoại dài hoặc AI đang stream.
- **`0` `:has()` và `0` `:is()`** trong CSS sinh ra — giữ tốc độ tính toán style ổn định.
- **Kích thước payload gọn (`< 90 KB`, hiện `87.1 KB` + `36.3 KB` Studio nạp lười)** — khởi động và hot-reload gần như tức thì (`1–2 ms` build).
- **Tối ưu GPU & DOM runtime:** Cô lập vùng nền bằng `contain: strict`, tự dừng giải mã video khi cửa sổ bị che khuất thật trên Windows (`Win32 Z-order Occlusion`), `applyConfig()` nén gọn CSS & cache diff, tách pha đọc/ghi DOM để triệt tiêu layout thrashing.
- **Bảo mật HTTP cục bộ:** mọi endpoint ghi (`POST /upload`, `POST /delete_media`) bắt buộc có header `X-Agy-Wp-Token` sinh từ OS CSPRNG (`128-bit`, so sánh constant-time) kèm kiểm tra `Origin` loopback/app; chặn path traversal (`..`, URL-encoded `%2e%2e`).
- **Cách ly namespace:** toàn bộ DOM, CSS, storage, CDP binding và Scheduled Task dùng tiền tố riêng `agy-wp-*`.

---

## Đối chứng hiệu năng thực tế

Số liệu `agy-wallpaper` đo trực tiếp trên Windows với cửa sổ Antigravity thật đang phát video nền `1080p` (`agy-wallpaper status`, `agy-wallpaper verify` và đo live qua CDP), đối chiếu cùng số liệu công bố của [antigravity-custom-theme-mod](https://github.com/furinamikuvn/antigravity-custom-theme-mod):

| Hạng mục đo | Bản cũ (Node / Python) | Bản Rust gốc (`antigravity-custom-theme-mod`) | `agy-wallpaper` | Mức cải thiện |
| :--- | :--- | :--- | :--- | :--- |
| **Working Set RAM daemon** | `63.06 MB` | `1.62 – 1.64 MB` | **`0.89 – 1.21 MB`** *(idle / đang stream 1080p)* | Thấp hơn **26–45%** bản Rust gốc (**~52–70×** bản cũ) |
| **Private Memory daemon** | `86.42 MB` | `0.95 – 1.34 MB` *(MSVC)* | **`2.62 MB`** *(MinGW GNU)* | Giảm **~33×** so với bản cũ |
| **CPU daemon thực tế** | — | — | **`0.000%`** *(mẫu 2.1s, poll thích ứng 3s)* | Gần như bằng 0 |
| **Kích thước payload (`dist/*.js`)** | `1,744.2 KB` | `278.6 KB` | **`87.1 KB`** + **`36.3 KB`** Studio *(lazy)* | Nhỏ hơn **3.2×** bản Rust gốc (**20.0×** bản cũ) |
| **Thời gian build payload** | Python + Pillow | `1 ms` | **`1 ms`** | Tức thì |
| **`<style>` active (`styleBytes`)** | `53,020 bytes` | `22,610 bytes` | **`22,203 bytes`** *(compact + diff cache, + `319 B` metrics)* | Giảm **58.1%** so với bản cũ |
| **Độ trễ `applyConfig()` runtime** | — | — | **`0.22 ms`** *(TB 20 lần · `4` DOM node gốc)* | Siêu mượt dưới 0.3 ms |
| **Asset nặng đóng gói sẵn trong repo** | `~25 MB` | `~25 MB` | **`0 B`** | Loại bỏ **100%** tệp mẫu dư |
| **CSS `:has()` / `:is()` toàn cục** | `7` rules | `0` | **`0`** | Loại bỏ **100%** |
| **Live `backdrop-filter: blur()`** | `1` (`blur(10px)`) | `0` | **`0`** | Loại bỏ **100%** |

---

## Yêu cầu hệ thống

- **Antigravity 2.38+** chạy kèm cổng gỡ lỗi CDP cục bộ (`DevToolsActivePort`; lệnh `install` tự gắn `--remote-debugging-port=0` vào shortcut nếu chưa có).
- **[Rust toolchain](https://rustup.rs/) (`cargo` / `rustc`)** để biên dịch từ mã nguồn. Sau khi build xong binary trong `target/release/`, quá trình chạy nền **không cần Node.js hay Python**.

---

## Cài đặt nhanh

### Cài nhanh bằng AI Agent (Antigravity / Claude / Codex)
Chỉ cần gửi đường dẫn repo này cho AI Agent của bạn kèm câu lệnh:

> *"Clone `https://github.com/hwngnguyxn7k/agy-wallpaper`, build release bằng Cargo, chạy bộ cài `scripts/install-win.ps1` (hoặc `scripts/install-unix.sh install` trên macOS/Linux) rồi kiểm tra bằng `agy-wallpaper verify`."*

Sau khi cài xong, toàn bộ runtime nằm độc lập tại **`~/.gemini/antigravity/agy-wallpaper/`** — bạn có thể dời hoặc xóa thư mục source code vừa clone mà mod vẫn tự chạy bình thường.

### Windows (PowerShell)
```powershell
git clone https://github.com/hwngnguyxn7k/agy-wallpaper.git
cd agy-wallpaper

# 1. Biên dịch binary release & cài runtime vào %USERPROFILE%\.gemini\antigravity\agy-wallpaper\
.\scripts\install-win.ps1

# 2. Kiểm tra trạng thái & CDP live
.\target\release\agy-wallpaper.exe status
.\target\release\agy-wallpaper.exe verify
```

> Hoặc mở **`.\agy-wallpaper.bat`** để dùng menu tương tác. Chạy bằng PowerShell **Run as Administrator** nếu muốn đăng ký Windows Task Scheduler (`AgyWallpaperDaemon`); nếu chạy quyền thường, bộ cài tự fallback sang `Startup\AgyWallpaperDaemon.lnk`.

### macOS / Linux
```bash
git clone https://github.com/hwngnguyxn7k/agy-wallpaper.git
cd agy-wallpaper

./scripts/install-unix.sh install
./target/release/agy-wallpaper verify
```

---

## Hướng dẫn sử dụng Wallpaper Studio

1. Mở **Antigravity** — biểu tượng **Wallpaper** xuất hiện ở góc phải thanh tiêu đề, ngay bên trái dấu **`⋮`**.
2. Bấm vào biểu tượng để mở **Wallpaper Studio**:
   - Bấm **Tải Ảnh / Video** hoặc **kéo-thả** tệp trực tiếp vào bảng Studio để thêm vào **Thư viện Ảnh & Video** (hỗ trợ cả ảnh lẫn video chung một danh sách).
   - Kéo thanh **Độ sáng nền (`0–100%`)** (giảm dần sẽ tối về đen cho toàn bộ nền cửa sổ) và **Độ mờ khung chat (`0–100%`)** (tăng dần độ mờ blur cho nền khung chat, kéo tối đa sẽ khớp độ mờ của Sidebar & thanh tiêu đề).
   - Bật **Đồng bộ màu theo nền** để giao diện tự đổi tông màu khớp với ảnh/video đang dùng, hoặc chọn 1 trong 4 preset có sẵn.
   - Chọn kiểu khung nhập liệu: **Mặc định**, **Kính trong** hoặc **Liquid Glass**.
   - Cần tắt tạm hiệu ứng về giao diện gốc? Gạt công tắc **Đang bật Mod / Đã tắt Mod** ở góc trên bên phải Studio.

---

## Danh sách lệnh CLI

| Lệnh | Mô tả |
| :--- | :--- |
| `agy-wallpaper build` | Biên dịch `themes/themes.json` + `engine/core.js` → `dist/wallpaper_payload.js` & `dist/studio.js` |
| `agy-wallpaper start` | Khởi chạy daemon chạy nền (`agy-wallpaper-daemon`) |
| `agy-wallpaper stop` | Dừng daemon đang chạy |
| `agy-wallpaper status` | Hiển thị PID daemon, RAM tiêu thụ, trạng thái payload và cổng CDP |
| `agy-wallpaper verify` | Kiểm tra trực tiếp trên cửa sổ Antigravity đang mở (`wallpaperActive`, `0` live blur, `0` `:has()`, nút mở Studio) |
| `agy-wallpaper themes` | Liệt kê các preset màu tích hợp |
| `agy-wallpaper install [--no-startup] [--watch-themes] [--in-place]` | Build & cài runtime sang `~/.gemini/antigravity/agy-wallpaper/`, đăng ký tự khởi động và chạy daemon |
| `agy-wallpaper uninstall [--purge]` | Gỡ tự khởi động, dừng daemon, xóa binary/payload và khôi phục UI gốc (`--purge` xóa luôn cấu hình & media đã tải) |

---

## Cấu hình & biến môi trường

Cấu hình người dùng và ảnh/video đã tải được lưu tại **`~/.gemini/antigravity/agy-wallpaper/`** (`wallpaper_config.json` & `themes/user_media/`, giữ nguyên khi cài đè cập nhật; có thể sao lưu/khôi phục qua **Xuất JSON / Nhập JSON** trong Studio).

| Biến môi trường | Mặc định | Mô tả |
| :--- | :--- | :--- |
| `AGY_WP_INSTALL_DIR` | `~/.gemini/antigravity/agy-wallpaper` | Ghi đè thư mục cài đặt runtime của mod |
| `AGY_WP_CONFIG_PATH` | `<install_dir>/wallpaper_config.json` | Ghi đè đường dẫn tệp cấu hình JSON |
| `AGY_WP_MEDIA_PORT` | `47829` | Cổng HTTP loopback ưu tiên cho Media Server (tự chuyển cổng trống nếu bị chiếm) |
| `ANTIGRAVITY_CDP_PORT_FILE` | *(tự dò)* | Đường dẫn tùy chỉnh tới `DevToolsActivePort` (có thể dùng `AGY_WP_PORT_FILE`) |

---

## Khắc phục sự cố

- **Không thấy biểu tượng Wallpaper trên thanh tiêu đề:** Chạy `agy-wallpaper status` và `agy-wallpaper verify` để kiểm tra daemon và cổng CDP. Nếu Antigravity mở không có cờ CDP, chạy lại `agy-wallpaper install` rồi khởi động lại Antigravity từ shortcut.
- **Tải ảnh/video không lưu được:** Đảm bảo daemon đang chạy (`agy-wallpaper status`) để máy chủ media cục bộ (`127.0.0.1:47829`) hoạt động; kiểm tra dung lượng tệp không vượt quá `150 MB`.
- **Khôi phục hoàn toàn giao diện gốc:** Chạy `agy-wallpaper uninstall` (hoặc gạt tắt nút **Mod** trong Studio nếu chỉ muốn tắt tạm thời).

---

## Giấy phép

Phát hành theo giấy phép **MIT** — xem chi tiết tại [LICENSE](LICENSE).  
Fork từ [antigravity-custom-theme-mod](https://github.com/furinamikuvn/antigravity-custom-theme-mod).
