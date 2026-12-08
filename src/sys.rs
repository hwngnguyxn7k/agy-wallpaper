use crate::Result;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Condvar, Mutex, OnceLock};
use std::time::Duration;

#[derive(Debug, Clone, Copy)]
pub struct MemoryStats {
    pub working_set_kb: u64,
    pub private_kb: Option<u64>,
}

static SHUTDOWN_FLAG: OnceLock<&'static AtomicBool> = OnceLock::new();

pub fn register_shutdown_flag(flag: &'static AtomicBool) {
    let _ = SHUTDOWN_FLAG.set(flag);

    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::System::Console::SetConsoleCtrlHandler;
        extern "system" fn handler(_ctrl_type: u32) -> i32 {
            if let Some(f) = SHUTDOWN_FLAG.get() {
                f.store(true, Ordering::SeqCst);
            }
            1
        }
        SetConsoleCtrlHandler(Some(handler), 1);
    }

    #[cfg(unix)]
    unsafe {
        extern "C" {
            fn signal(sig: i32, handler: extern "C" fn(i32)) -> usize;
        }
        extern "C" fn handler(_sig: i32) {
            if let Some(f) = SHUTDOWN_FLAG.get() {
                f.store(true, Ordering::SeqCst);
            }
        }
        signal(2, handler);
        signal(15, handler);
    }
}

#[cfg(windows)]
pub fn is_pid_alive(pid: u32) -> bool {
    if pid == 0 {
        return false;
    }
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{
        GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    const STILL_ACTIVE: u32 = 259;

    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return false;
        }
        let mut exit_code: u32 = 0;
        let ok = GetExitCodeProcess(handle, &mut exit_code);
        CloseHandle(handle);
        ok != 0 && exit_code == STILL_ACTIVE
    }
}

#[cfg(unix)]
pub fn is_pid_alive(pid: u32) -> bool {
    if pid == 0 {
        return false;
    }
    extern "C" {
        fn kill(pid: i32, sig: i32) -> i32;
    }
    unsafe { kill(pid as i32, 0) == 0 }
}

#[cfg(windows)]
pub fn terminate_pid(pid: u32) -> bool {
    if pid == 0 {
        return false;
    }
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{OpenProcess, TerminateProcess, PROCESS_TERMINATE};

    unsafe {
        let handle = OpenProcess(PROCESS_TERMINATE, 0, pid);
        if handle.is_null() {
            return false;
        }
        let ok = TerminateProcess(handle, 0);
        CloseHandle(handle);
        ok != 0
    }
}

#[cfg(unix)]
pub fn terminate_pid(pid: u32) -> bool {
    if pid == 0 {
        return false;
    }
    extern "C" {
        fn kill(pid: i32, sig: i32) -> i32;
    }
    unsafe { kill(pid as i32, 15) == 0 }
}

#[cfg(windows)]
pub fn process_memory_stats(pid: u32) -> Option<MemoryStats> {
    use std::mem::{size_of, zeroed};
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::ProcessStatus::{
        K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS, PROCESS_MEMORY_COUNTERS_EX,
    };
    use windows_sys::Win32::System::Threading::{
        OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_VM_READ,
    };

    unsafe {
        let mut handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ, 0, pid);
        if handle.is_null() {
            handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        }
        if handle.is_null() {
            return None;
        }
        let mut pmc: PROCESS_MEMORY_COUNTERS_EX = zeroed();
        pmc.cb = size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32;
        let ok = K32GetProcessMemoryInfo(
            handle,
            (&mut pmc as *mut PROCESS_MEMORY_COUNTERS_EX).cast::<PROCESS_MEMORY_COUNTERS>(),
            pmc.cb,
        );
        CloseHandle(handle);
        if ok == 0 {
            return None;
        }
        Some(MemoryStats {
            working_set_kb: (pmc.WorkingSetSize as u64) / 1024,
            private_kb: Some((pmc.PrivateUsage as u64) / 1024),
        })
    }
}

#[cfg(target_os = "linux")]
pub fn process_memory_stats(pid: u32) -> Option<MemoryStats> {
    let status = std::fs::read_to_string(format!("/proc/{pid}/status")).ok()?;
    for line in status.lines() {
        if let Some(rest) = line.strip_prefix("VmRSS:") {
            let kb: u64 = rest.split_whitespace().next()?.parse().ok()?;
            return Some(MemoryStats {
                working_set_kb: kb,
                private_kb: None,
            });
        }
    }
    None
}

#[cfg(target_os = "macos")]
pub fn process_memory_stats(pid: u32) -> Option<MemoryStats> {
    let out = Command::new("ps")
        .args(["-o", "rss=", "-p", &pid.to_string()])
        .output()
        .ok()?;
    let kb: u64 = String::from_utf8_lossy(&out.stdout).trim().parse().ok()?;
    Some(MemoryStats {
        working_set_kb: kb,
        private_kb: None,
    })
}

/// Ask Windows to reclaim idle working-set pages immediately after transient payload injection.
#[cfg(windows)]
pub fn trim_working_set() {
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, SetProcessWorkingSetSize};
    unsafe {
        let _ = SetProcessWorkingSetSize(GetCurrentProcess(), usize::MAX, usize::MAX);
    }
}

#[cfg(not(windows))]
pub fn trim_working_set() {}

pub fn spawn_detached(exe: &Path, args: &[&str], workdir: &Path) -> Result<u32> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        const CREATE_BREAKAWAY_FROM_JOB: u32 = 0x0100_0000;

        let make_cmd = |flags: u32| {
            let mut cmd = Command::new(exe);
            cmd.args(args)
                .current_dir(workdir)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .creation_flags(flags);
            cmd
        };

        let base_flags = CREATE_NO_WINDOW | DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP;
        let child = match make_cmd(base_flags | CREATE_BREAKAWAY_FROM_JOB).spawn() {
            Ok(c) => c,
            Err(_) => make_cmd(base_flags).spawn()?,
        };
        Ok(child.id())
    }

    #[cfg(not(windows))]
    {
        let mut cmd = Command::new(exe);
        cmd.args(args)
            .current_dir(workdir)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        let child = cmd.spawn()?;
        Ok(child.id())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ScreenRect {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

impl ScreenRect {
    pub fn width(self) -> i64 {
        (self.right as i64 - self.left as i64).max(0)
    }

    pub fn height(self) -> i64 {
        (self.bottom as i64 - self.top as i64).max(0)
    }

    pub fn area(self) -> i64 {
        self.width() * self.height()
    }

    pub fn intersect(self, other: Self) -> Option<Self> {
        let left = self.left.max(other.left);
        let top = self.top.max(other.top);
        let right = self.right.min(other.right);
        let bottom = self.bottom.min(other.bottom);
        (right > left && bottom > top).then_some(Self {
            left,
            top,
            right,
            bottom,
        })
    }
}

/// Subtracts `cover` from `base`, pushing up to 4 non-overlapping remaining rectangles into `out`.
pub fn subtract_rect(base: ScreenRect, cover: ScreenRect, out: &mut Vec<ScreenRect>) {
    let Some(inter) = base.intersect(cover) else {
        out.push(base);
        return;
    };
    if inter.top > base.top {
        out.push(ScreenRect {
            left: base.left,
            top: base.top,
            right: base.right,
            bottom: inter.top,
        });
    }
    if inter.bottom < base.bottom {
        out.push(ScreenRect {
            left: base.left,
            top: inter.bottom,
            right: base.right,
            bottom: base.bottom,
        });
    }
    if inter.left > base.left {
        out.push(ScreenRect {
            left: base.left,
            top: inter.top,
            right: inter.left,
            bottom: inter.bottom,
        });
    }
    if inter.right < base.right {
        out.push(ScreenRect {
            left: inter.right,
            top: inter.top,
            right: base.right,
            bottom: inter.bottom,
        });
    }
}

/// Returns true if `covers` occlude >= 98% of `target`.
pub fn is_rect_occluded(target: ScreenRect, covers: &[ScreenRect]) -> bool {
    let total_area = target.area();
    if total_area <= 0 {
        return true;
    }
    let threshold = total_area / 50; // 2% visible threshold
    let mut visible = vec![target];
    let mut next = Vec::with_capacity(16);

    for &cover in covers {
        if cover.intersect(target).is_none() {
            continue;
        }
        next.clear();
        for rect in &visible {
            subtract_rect(*rect, cover, &mut next);
        }
        std::mem::swap(&mut visible, &mut next);
        if visible.is_empty() {
            return true;
        }
        let rem_area: i64 = visible.iter().map(|r| r.area()).sum();
        if rem_area <= threshold {
            return true;
        }
        if visible.len() > 64 {
            // Heavily fragmented by many small overlapping windows -> still visibly exposed.
            return false;
        }
    }
    let rem_area: i64 = visible.iter().map(|r| r.area()).sum();
    rem_area <= threshold
}

/// Returns `true` when ALL Antigravity windows are hidden from view (minimized, cloaked on another
/// virtual desktop, or >= 98% covered by opaque windows above them in Z-order).
/// Returns `false` if any Antigravity window is visible on screen (even when unfocused, e.g. clicking Taskbar).
#[cfg(windows)]
pub fn is_antigravity_occluded() -> bool {
    use std::collections::HashMap;
    use std::mem::{size_of, zeroed};
    use windows_sys::Win32::Foundation::{BOOL, CloseHandle, HWND, LPARAM, RECT};
    use windows_sys::Win32::Graphics::Dwm::{
        DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS,
    };
    use windows_sys::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    };
    use windows_sys::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetForegroundWindow, GetLayeredWindowAttributes, GetWindow,
        GetWindowLongPtrW, GetWindowRect, GetWindowTextLengthW, GetWindowThreadProcessId,
        IsIconic, IsWindowVisible, GWL_EXSTYLE, GW_HWNDPREV, LWA_ALPHA, WS_EX_LAYERED,
        WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT,
    };

    unsafe fn is_cloaked(hwnd: HWND) -> bool {
        let mut cloaked: u32 = 0;
        let hr = DwmGetWindowAttribute(
            hwnd,
            DWMWA_CLOAKED as u32,
            (&mut cloaked as *mut u32).cast(),
            size_of::<u32>() as u32,
        );
        hr == 0 && cloaked != 0
    }

    unsafe fn frame_rect(hwnd: HWND) -> Option<ScreenRect> {
        let mut r: RECT = zeroed();
        let hr = DwmGetWindowAttribute(
            hwnd,
            DWMWA_EXTENDED_FRAME_BOUNDS as u32,
            (&mut r as *mut RECT).cast(),
            size_of::<RECT>() as u32,
        );
        if hr != 0 && GetWindowRect(hwnd, &mut r) == 0 {
            return None;
        }
        let sr = ScreenRect {
            left: r.left,
            top: r.top,
            right: r.right,
            bottom: r.bottom,
        };
        (sr.area() > 0).then_some(sr)
    }

    unsafe fn is_antigravity_pid_uncached(pid: u32) -> bool {
        let mut matched = false;
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if !handle.is_null() {
            let mut buf = [0u16; 260];
            let mut len = buf.len() as u32;
            if QueryFullProcessImageNameW(handle, 0, buf.as_mut_ptr(), &mut len) != 0 && len > 0 {
                let path = String::from_utf16_lossy(&buf[..len as usize]);
                let fname = path.rsplit(['\\', '/']).next().unwrap_or("");
                matched = fname.eq_ignore_ascii_case("antigravity.exe");
            }
            CloseHandle(handle);
        }
        matched
    }

    unsafe fn is_antigravity_pid(pid: u32, cache: &mut HashMap<u32, bool>) -> bool {
        if let Some(&cached) = cache.get(&pid) {
            return cached;
        }
        let matched = is_antigravity_pid_uncached(pid);
        cache.insert(pid, matched);
        matched
    }

    struct EnumCtx {
        pid_cache: HashMap<u32, bool>,
        agy_windows: Vec<HWND>,
    }

    unsafe extern "system" fn enum_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let ctx = &mut *(lparam as *mut EnumCtx);
        if IsWindowVisible(hwnd) == 0 {
            return 1;
        }
        let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32;
        if (ex_style & WS_EX_TOOLWINDOW) != 0 {
            return 1;
        }
        if GetWindowTextLengthW(hwnd) <= 0 {
            return 1;
        }
        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid != 0 && is_antigravity_pid(pid, &mut ctx.pid_cache) {
            ctx.agy_windows.push(hwnd);
        }
        1
    }

    unsafe {
        use std::sync::atomic::AtomicU32;
        static LAST_AGY_PID: AtomicU32 = AtomicU32::new(0);

        // Zero-allocation fast-path: if Antigravity is the foreground window, skip EnumWindows completely.
        let fg = GetForegroundWindow();
        if !fg.is_null() && IsWindowVisible(fg) != 0 && IsIconic(fg) == 0 && !is_cloaked(fg) {
            let mut fg_pid: u32 = 0;
            GetWindowThreadProcessId(fg, &mut fg_pid);
            if fg_pid != 0 {
                let cached_pid = LAST_AGY_PID.load(Ordering::Relaxed);
                if fg_pid == cached_pid || is_antigravity_pid_uncached(fg_pid) {
                    if fg_pid != cached_pid {
                        LAST_AGY_PID.store(fg_pid, Ordering::Relaxed);
                    }
                    return false;
                }
            }
        }

        let mut ctx = EnumCtx {
            pid_cache: HashMap::with_capacity(32),
            agy_windows: Vec::with_capacity(4),
        };
        EnumWindows(Some(enum_proc), (&mut ctx as *mut EnumCtx) as LPARAM);
        if ctx.agy_windows.is_empty() {
            return false;
        }

        for &hwnd in &ctx.agy_windows {
            if IsIconic(hwnd) != 0 || is_cloaked(hwnd) {
                continue;
            }
            if fg == hwnd {
                return false;
            }
            let Some(mut target_rect) = frame_rect(hwnd) else {
                continue;
            };
            // Ignore tiny hidden helper windows owned by Electron
            if target_rect.width() < 200 || target_rect.height() < 150 {
                continue;
            }
            // Clamp to the monitor bounds so off-screen borders of maximized windows never count as visible
            let hmon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
            if !hmon.is_null() {
                let mut mi: MONITORINFO = zeroed();
                mi.cbSize = size_of::<MONITORINFO>() as u32;
                if GetMonitorInfoW(hmon, &mut mi) != 0 {
                    let mon_rect = ScreenRect {
                        left: mi.rcMonitor.left,
                        top: mi.rcMonitor.top,
                        right: mi.rcMonitor.right,
                        bottom: mi.rcMonitor.bottom,
                    };
                    if let Some(clamped) = target_rect.intersect(mon_rect) {
                        target_rect = clamped;
                    }
                }
            }

            let mut covers: Vec<ScreenRect> = Vec::with_capacity(16);
            let mut cur = GetWindow(hwnd, GW_HWNDPREV);
            let mut guard = 0usize;
            while !cur.is_null() && guard < 256 {
                guard += 1;
                if IsWindowVisible(cur) != 0 && IsIconic(cur) == 0 && !is_cloaked(cur) {
                    let ex = GetWindowLongPtrW(cur, GWL_EXSTYLE) as u32;
                    let transparent = (ex & WS_EX_TRANSPARENT) != 0;
                    let tool = (ex & WS_EX_TOOLWINDOW) != 0;
                    let mut translucent = false;
                    if (ex & WS_EX_LAYERED) != 0 {
                        let mut alpha: u8 = 255;
                        let mut flags: u32 = 0;
                        if GetLayeredWindowAttributes(cur, std::ptr::null_mut(), &mut alpha, &mut flags)
                            != 0
                            && (flags & LWA_ALPHA) != 0
                            && alpha < 245
                        {
                            translucent = true;
                        }
                    }
                    if !transparent && !tool && !translucent {
                        if let Some(cr) = frame_rect(cur) {
                            if cr.intersect(target_rect).is_some() {
                                covers.push(cr);
                            }
                        }
                    }
                }
                cur = GetWindow(cur, GW_HWNDPREV);
            }

            if !is_rect_occluded(target_rect, &covers) {
                return false;
            }
        }

        true
    }
}

#[cfg(not(windows))]
pub fn is_antigravity_occluded() -> bool {
    false
}

static OCCLUSION_SIGNAL: OnceLock<(Mutex<bool>, Condvar)> = OnceLock::new();

fn occlusion_signal() -> &'static (Mutex<bool>, Condvar) {
    OCCLUSION_SIGNAL.get_or_init(|| (Mutex::new(true), Condvar::new()))
}

pub fn notify_occlusion_change() {
    let (lock, cvar) = occlusion_signal();
    if let Ok(mut dirty) = lock.lock() {
        *dirty = true;
        cvar.notify_all();
    }
}

/// Waits up to `timeout` for a Win32 window/desktop event signaling potential occlusion change.
/// Returns `true` if woken by an event, `false` on timeout.
pub fn wait_occlusion_event(timeout: Duration) -> bool {
    let (lock, cvar) = occlusion_signal();
    let Ok(mut dirty) = lock.lock() else {
        std::thread::sleep(timeout);
        return false;
    };
    if *dirty {
        *dirty = false;
        return true;
    }
    let Ok((mut guard, _)) = cvar.wait_timeout(dirty, timeout) else {
        return false;
    };
    if *guard {
        *guard = false;
        true
    } else {
        false
    }
}

/// Event-driven Win32 window hook (0% idle CPU via `GetMessageW` + `SetWinEventHook`).
pub struct OcclusionWatcher {
    #[cfg(windows)]
    thread_id: Arc<AtomicU32>,
    #[cfg(windows)]
    stop_flag: Arc<AtomicBool>,
    #[cfg(windows)]
    handle: Option<std::thread::JoinHandle<()>>,
}

impl OcclusionWatcher {
    #[cfg(windows)]
    pub fn start() -> Self {
        use std::mem::zeroed;
        use windows_sys::Win32::Foundation::HWND;
        use windows_sys::Win32::System::Threading::GetCurrentThreadId;
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            DispatchMessageW, GetMessageW, PeekMessageW, TranslateMessage, MSG, PM_NOREMOVE,
        };

        type HWineventHook = *mut core::ffi::c_void;
        type WinEventProc = unsafe extern "system" fn(
            h_win_event_hook: HWineventHook,
            event: u32,
            hwnd: HWND,
            id_object: i32,
            id_child: i32,
            id_event_thread: u32,
            dwms_event_time: u32,
        );

        #[link(name = "user32")]
        extern "system" {
            fn SetWinEventHook(
                event_min: u32,
                event_max: u32,
                hmod_win_event_proc: *mut core::ffi::c_void,
                pfn_win_event_proc: WinEventProc,
                id_process: u32,
                id_thread: u32,
                dw_flags: u32,
            ) -> HWineventHook;
            fn UnhookWinEvent(h_win_event_hook: HWineventHook) -> i32;
        }

        const WINEVENT_OUTOFCONTEXT: u32 = 0x0000;
        const WINEVENT_SKIPOWNPROCESS: u32 = 0x0002;
        const EVENT_SYSTEM_FOREGROUND: u32 = 0x0003;
        const EVENT_SYSTEM_MOVESIZEEND: u32 = 0x000B;
        const EVENT_SYSTEM_MINIMIZEEND: u32 = 0x0017;
        const EVENT_OBJECT_CLOAKED: u32 = 0x8017;
        const EVENT_OBJECT_UNCLOAKED: u32 = 0x8018;
        const OBJID_WINDOW: i32 = 0;

        unsafe extern "system" fn on_win_event(
            _hook: HWineventHook,
            _event: u32,
            hwnd: HWND,
            id_object: i32,
            _id_child: i32,
            _thread: u32,
            _time: u32,
        ) {
            if !hwnd.is_null() && id_object == OBJID_WINDOW {
                notify_occlusion_change();
            }
        }

        let thread_id = Arc::new(AtomicU32::new(0));
        let stop_flag = Arc::new(AtomicBool::new(false));
        let tid_clone = Arc::clone(&thread_id);
        let stop_clone = Arc::clone(&stop_flag);
        let handle = std::thread::Builder::new()
            .name("win-occ-hook".to_string())
            .stack_size(128 * 1024)
            .spawn(move || unsafe {
                let mut msg: MSG = zeroed();
                // Force creation of the thread message queue before publishing thread_id so PostThreadMessageW never races.
                let _ = PeekMessageW(&mut msg, core::ptr::null_mut(), 0, 0, PM_NOREMOVE);
                let tid = GetCurrentThreadId();
                tid_clone.store(tid, Ordering::Release);
                if stop_clone.load(Ordering::Acquire) {
                    return;
                }
                let flags = WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS;
                let hooks = [
                    SetWinEventHook(
                        EVENT_SYSTEM_FOREGROUND,
                        EVENT_SYSTEM_FOREGROUND,
                        core::ptr::null_mut(),
                        on_win_event,
                        0,
                        0,
                        flags,
                    ),
                    SetWinEventHook(
                        EVENT_SYSTEM_MOVESIZEEND,
                        EVENT_SYSTEM_MINIMIZEEND,
                        core::ptr::null_mut(),
                        on_win_event,
                        0,
                        0,
                        flags,
                    ),
                    SetWinEventHook(
                        EVENT_OBJECT_CLOAKED,
                        EVENT_OBJECT_UNCLOAKED,
                        core::ptr::null_mut(),
                        on_win_event,
                        0,
                        0,
                        flags,
                    ),
                ];

                while !stop_clone.load(Ordering::Acquire)
                    && GetMessageW(&mut msg, core::ptr::null_mut(), 0, 0) > 0
                {
                    TranslateMessage(&msg);
                    DispatchMessageW(&msg);
                }

                for h in hooks {
                    if !h.is_null() {
                        UnhookWinEvent(h);
                    }
                }
            })
            .ok();

        Self {
            thread_id,
            stop_flag,
            handle,
        }
    }

    #[cfg(not(windows))]
    pub fn start() -> Self {
        Self {}
    }

    #[cfg(windows)]
    pub fn stop(&mut self) {
        use windows_sys::Win32::UI::WindowsAndMessaging::{PostThreadMessageW, WM_QUIT};
        self.stop_flag.store(true, Ordering::Release);
        for _ in 0..50 {
            let tid = self.thread_id.load(Ordering::Acquire);
            if tid != 0 {
                let ok = unsafe { PostThreadMessageW(tid, WM_QUIT, 0, 0) };
                if ok != 0 {
                    break;
                }
            }
            std::thread::sleep(Duration::from_millis(2));
        }
        if let Some(h) = self.handle.take() {
            let _ = h.join();
        }
    }

    #[cfg(not(windows))]
    pub fn stop(&mut self) {}
}

impl Drop for OcclusionWatcher {
    fn drop(&mut self) {
        self.stop();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn self_pid_and_memory_stats() {
        let pid = std::process::id();
        assert!(is_pid_alive(pid));
        assert!(!is_pid_alive(0));
        let mem = process_memory_stats(pid).expect("memory stats for current process");
        assert!(mem.working_set_kb > 0);
        trim_working_set();
    }

    #[test]
    fn rect_occlusion_handles_taskbar_split_screen_and_full_cover() {
        let agy = ScreenRect {
            left: 0,
            top: 0,
            right: 1920,
            bottom: 1080,
        };
        // Clicking taskbar only covers bottom 48px -> still visible
        let taskbar = ScreenRect {
            left: 0,
            top: 1032,
            right: 1920,
            bottom: 1080,
        };
        assert!(!is_rect_occluded(agy, &[taskbar]));

        // Half-screen app covering left half -> still visible
        let left_half = ScreenRect {
            left: 0,
            top: 0,
            right: 960,
            bottom: 1080,
        };
        assert!(!is_rect_occluded(agy, &[left_half]));

        // Two side-by-side windows covering 100% -> occluded
        let right_half = ScreenRect {
            left: 960,
            top: 0,
            right: 1920,
            bottom: 1080,
        };
        assert!(is_rect_occluded(agy, &[left_half, right_half]));

        // Fullscreen window covering Antigravity -> occluded
        assert!(is_rect_occluded(agy, &[agy]));
    }

    #[test]
    fn occlusion_watcher_starts_notifies_and_stops_cleanly() {
        let mut watcher = OcclusionWatcher::start();
        notify_occlusion_change();
        assert!(wait_occlusion_event(Duration::from_millis(200)));
        watcher.stop();
    }
}
