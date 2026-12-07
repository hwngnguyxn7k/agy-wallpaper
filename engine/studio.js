window.__AGY_WP_LAZY_STUDIO__ = function(ctx) {
  const {
    THEMES,
    THEME_KEYS,
    DEFAULT_THEME_KEY,
    STORAGE_THEME,
    STORAGE_BUBBLE,
    STORAGE_INPUT,
    STORAGE_DIMMING,
    STORAGE_CHAT_OVERLAY,
    STORAGE_MOD_ENABLED,
    STORAGE_WP_MODE,
    STORAGE_CUSTOM_WP,
    STORAGE_CUSTOM_VIDEO,
    STORAGE_AUTO_COLOR,
    CHECK_SVG,
    INPUT_STYLES,
    escapeHtml,
    canonicalMediaKey,
    isSameMediaUrl,
    deriveMediaName,
    getMediaLibrary,
    upsertSavedMedia,
    removeSavedMediaFromStore,
    getState,
    getEffectiveTheme,
    resolveMediaUrl,
    sanitizeCssUrl,
    applyConfig
  } = ctx;

  const I18N = {
    en: {
      title: 'Wallpaper Studio',
      subtitle: 'Chat-fitted live/static wallpaper with auto-blurred outer frame.',
      modOn: 'Mod ON',
      modOff: 'Mod OFF',
      dim: 'Dim',
      chatOverlay: 'Chat Overlay',
      modeImage: 'Static Image',
      modeVideo: 'Live Video',
      uploadBtn: 'Upload Image / Video',
      dropHint: 'Click Upload or drag & drop JPG, PNG, WebP, AVIF, GIF, MP4, WebM, MOV anywhere here',
      exportJson: 'Export JSON',
      copied: 'Copied ✓',
      importJson: 'Import JSON',
      applyJson: 'Apply JSON',
      reset: 'Reset Defaults',
      themeStyleTitle: 'Theme',
      themeStyleDesc: 'Glass, bubble & input frame style.',
      autoSyncLabel: 'Sync with Wallpaper',
      autoSyncHint: 'Auto-extracts accent & glass palette from active image/video',
      autoSyncNeedMedia: 'Select or upload an image/video to auto-sync colors.',
      composerRowLabel: 'Input Frame',
      libraryAll: 'Wallpaper Library',
      libraryEmptyAll: 'No uploaded images or videos yet — click here or drop a JPG, PNG, WebP, AVIF, GIF, MP4, WebM, or MOV file.',
      clearWallpaper: 'Use Preset Gradient Only',
      uploadingImg: 'Optimizing & uploading image...',
      uploadingVid: 'Uploading video...',
      uploadedDup: 'Selected existing media from library.',
      uploadedOk: 'Saved & applied!',
      uploadErr: 'Could not load selected file.',
      deletedImg: 'Image removed from library.',
      deletedVid: 'Video removed from library.',
      deleteTitle: 'Delete from library',
      savedImgTag: 'IMAGE',
      savedVidTag: 'VIDEO',
      invalidJson: 'Invalid JSON: ',
      lightTag: 'Light',
      darkTag: 'Dark'
    },
    vi: {
      title: 'Wallpaper Studio',
      subtitle: 'Nền ảnh/video khớp chiều cao khung chat, viền ngoài tự làm mờ theo nền.',
      modOn: 'Đang bật Mod',
      modOff: 'Đã tắt Mod',
      dim: 'Độ tối nền',
      chatOverlay: 'Phủ vùng Chat',
      modeImage: 'Ảnh tĩnh',
      modeVideo: 'Video động',
      uploadBtn: 'Tải Ảnh / Video',
      dropHint: 'Bấm tải lên hoặc kéo thả JPG, PNG, WebP, AVIF, GIF, MP4, WebM, MOV vào bất kỳ đâu trong bảng',
      exportJson: 'Xuất JSON',
      copied: 'Đã chép ✓',
      importJson: 'Nhập JSON',
      applyJson: 'Áp dụng JSON',
      reset: 'Đặt lại mặc định',
      themeStyleTitle: 'Chủ đề',
      themeStyleDesc: 'Màu kính, bong bóng & khung nhập.',
      autoSyncLabel: 'Đồng bộ màu theo nền',
      autoSyncHint: 'Tự động trích bảng màu từ ảnh hoặc video nền đang phát',
      autoSyncNeedMedia: 'Chọn hoặc tải 1 ảnh/video nền để tự đồng bộ màu.',
      composerRowLabel: 'Kiểu khung nhập',
      libraryAll: 'Thư viện Ảnh & Video',
      libraryEmptyAll: 'Chưa có ảnh hoặc video nào — bấm vào đây hoặc kéo thả JPG, PNG, WebP, AVIF, GIF, MP4, WebM, MOV.',
      clearWallpaper: 'Dùng nền Gradient thuần CSS',
      uploadingImg: 'Đang tối ưu & tải ảnh lên...',
      uploadingVid: 'Đang tải video lên...',
      uploadedDup: 'Đã chọn lại tệp trùng khớp trong thư viện.',
      uploadedOk: 'Đã lưu & áp dụng!',
      uploadErr: 'Không thể nạp tệp đã chọn.',
      deletedImg: 'Đã xóa ảnh khỏi thư viện.',
      deletedVid: 'Đã xóa video khỏi thư viện.',
      deleteTitle: 'Xóa khỏi thư viện',
      savedImgTag: 'ẢNH',
      savedVidTag: 'VIDEO',
      invalidJson: 'JSON không hợp lệ: ',
      lightTag: 'Sáng',
      darkTag: 'Tối'
    }
  };

  function t(lang, key) {
    return (I18N[lang] && I18N[lang][key]) || I18N.en[key] || key;
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n <= 0) return '';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  }

  function authHeaders(extra = {}) {
    const headers = { ...extra };
    if (window.__AGY_WP_TOKEN__) {
      headers['X-Agy-Wp-Token'] = String(window.__AGY_WP_TOKEN__);
    }
    return headers;
  }

  function compressWallpaperImageFile(file, maxDim = 2560) {
    if (!file || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      return Promise.resolve(file);
    }
    const lowerName = String(file.name || '').toLowerCase();
    const lowerType = String(file.type || '').toLowerCase();
    if (lowerType === 'image/gif' || lowerType === 'image/avif' || /\.(gif|avif)$/i.test(lowerName)) {
      return Promise.resolve(file);
    }
    return new Promise((resolve) => {
      const objUrl = URL.createObjectURL(file);
      const img = new Image();
      const cleanup = () => { try { URL.revokeObjectURL(objUrl); } catch (e) {} };
      img.onload = () => {
        try {
          const natW = img.naturalWidth || 0;
          const natH = img.naturalHeight || 0;
          const longest = Math.max(natW, natH);
          if (!longest || (longest <= maxDim && file.size <= 1.5 * 1024 * 1024)) {
            cleanup();
            resolve(file);
            return;
          }
          const scale = longest > maxDim ? (maxDim / longest) : 1;
          const targetW = Math.max(1, Math.round(natW * scale));
          const targetH = Math.max(1, Math.round(natH * scale));
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const cctx = canvas.getContext('2d');
          if (!cctx) {
            cleanup();
            resolve(file);
            return;
          }
          cctx.drawImage(img, 0, 0, targetW, targetH);
          cleanup();
          if (typeof canvas.toBlob === 'function') {
            canvas.toBlob((blob) => {
              canvas.width = 0;
              canvas.height = 0;
              if (blob && blob.size > 0 && (longest > maxDim || blob.size < file.size)) {
                const base = String(file.name || 'wallpaper').replace(/\.[^.]+$/, '');
                resolve(new File([blob], `${base}.webp`, { type: 'image/webp' }));
              } else {
                resolve(file);
              }
            }, 'image/webp', 0.88);
          } else {
            canvas.width = 0;
            canvas.height = 0;
            resolve(file);
          }
        } catch (e) {
          cleanup();
          resolve(file);
        }
      };
      img.onerror = () => {
        cleanup();
        resolve(file);
      };
      img.src = objUrl;
    });
  }

  async function uploadMediaToServer(file, fallbackName) {
    const base = window.__AGY_WP_MEDIA_URL__ ? String(window.__AGY_WP_MEDIA_URL__).replace(/\/+$/, '') : '';
    if (!base) return null;
    try {
      const resp = await fetch(`${base}/upload?name=${encodeURIComponent(file.name || fallbackName)}`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': file.type || 'application/octet-stream' }),
        body: file
      });
      if (resp.ok) {
        const info = await resp.json();
        if (info && info.url) return info;
      }
    } catch (err) {}
    return null;
  }

  function closeModal(backdrop) {
    if (!backdrop || backdrop.style.display === 'none' || backdrop.classList.contains('agy-wp-closing')) return;
    backdrop.classList.remove('agy-wp-open');
    backdrop.classList.add('agy-wp-closing');
    setTimeout(() => {
      if (backdrop.classList.contains('agy-wp-closing')) {
        backdrop.classList.remove('agy-wp-closing');
        backdrop.style.display = 'none';
      }
    }, 170);
  }

  function openModal() {
    let backdrop = document.getElementById('agy-wp-modal-backdrop');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = 'agy-wp-modal-backdrop';
      backdrop.setAttribute('translate', 'no');
      backdrop.setAttribute('data-agy-no-translate', '1');
      backdrop.style.cssText = 'position:fixed;inset:0;z-index:99999;display:none;align-items:center;justify-content:center;padding:20px;background:rgba(0,0,0,0.72);';
      backdrop.innerHTML = `
        <div id="agy-wp-modal-dialog" style="background:rgba(11,15,25,0.97);border:1.2px solid rgba(167,139,250,0.35);border-radius:15px;width:100%;max-width:680px;height:80vh;max-height:680px;display:flex;flex-direction:column;overflow:hidden;font-family:system-ui,-apple-system,sans-serif;">
          <div id="agy-wp-modal-header" style="display:flex;justify-content:space-between;align-items:center;padding:11px 18px;border-bottom:1px solid rgba(255,255,255,0.08);">
            <div style="display:flex;align-items:center;gap:8px;">
              <span id="agy-wp-modal-title" style="font-size:15px;font-weight:600;color:#f4f4f5;letter-spacing:-0.2px;">Wallpaper Studio</span>
            </div>
            <div style="display:flex;align-items:center;gap:6px;">
              <button id="agy-wp-mod-toggle" type="button" class="agy-wp-btn-anim" style="height:25px;padding:0 9px;border-radius:9999px;border:1px solid rgba(255,255,255,0.18);background:rgba(34,197,94,0.18);color:#bbf7d0;font-size:11px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:5px;white-space:nowrap;"></button>
              <div style="display:inline-flex;border-radius:6px;overflow:hidden;border:1px solid rgba(255,255,255,0.14);background:rgba(0,0,0,0.28);">
                <button id="agy-wp-lang-vi" type="button" class="agy-wp-btn-anim" style="padding:3px 8px;font-size:10.5px;cursor:pointer;border:none;background:transparent;color:#a1a1aa;">VI</button>
                <button id="agy-wp-lang-en" type="button" class="agy-wp-btn-anim" style="padding:3px 8px;font-size:10.5px;cursor:pointer;border:none;border-left:1px solid rgba(255,255,255,0.14);background:transparent;color:#a1a1aa;">EN</button>
              </div>
              <button id="agy-wp-modal-close-btn" type="button" class="agy-wp-btn-anim" style="background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.12);color:#d4d4d8;cursor:pointer;width:26px;height:26px;border-radius:7px;font-size:13px;display:flex;align-items:center;justify-content:center;">✕</button>
            </div>
          </div>
          <div id="agy-wp-modal-body" style="flex:1;overflow-y:auto;height:100%;"></div>
        </div>
      `;
      document.body.appendChild(backdrop);

      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) closeModal(backdrop);
      });
      backdrop.querySelector('#agy-wp-modal-close-btn').addEventListener('click', () => {
        closeModal(backdrop);
      });
      backdrop.querySelector('#agy-wp-mod-toggle').addEventListener('click', () => {
        const next = !getState().modEnabled;
        applyConfig({ modEnabled: next });
        renderStudio(backdrop.querySelector('#agy-wp-modal-body'));
      });
      backdrop.querySelector('#agy-wp-lang-vi').addEventListener('click', () => {
        applyConfig({ lang: 'vi' });
        renderStudio(backdrop.querySelector('#agy-wp-modal-body'));
      });
      backdrop.querySelector('#agy-wp-lang-en').addEventListener('click', () => {
        applyConfig({ lang: 'en' });
        renderStudio(backdrop.querySelector('#agy-wp-modal-body'));
      });
      if (window.__AGY_WP_MODAL_AC__) {
        try { window.__AGY_WP_MODAL_AC__.abort(); } catch (e) {}
      }
      window.__AGY_WP_MODAL_AC__ = new AbortController();
      window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && backdrop.style.display !== 'none') {
          closeModal(backdrop);
        }
      }, { signal: window.__AGY_WP_MODAL_AC__.signal });
    }

    backdrop.classList.remove('agy-wp-closing');
    backdrop.style.display = 'flex';
    renderStudio(backdrop.querySelector('#agy-wp-modal-body'));
    requestAnimationFrame(() => {
      backdrop.classList.add('agy-wp-open');
    });
  }

  function renderStudio(container) {
    const st = getState();
    const lang = st.lang === 'vi' ? 'vi' : 'en';
    const mainTheme = (typeof getEffectiveTheme === 'function' ? getEffectiveTheme(st) : null)
      || THEMES[st.themeName]
      || THEMES[DEFAULT_THEME_KEY];

    const titleEl = document.getElementById('agy-wp-modal-title');
    if (titleEl) titleEl.textContent = t(lang, 'title');
    const modBtn = document.getElementById('agy-wp-mod-toggle');
    if (modBtn) {
      const on = Boolean(st.modEnabled);
      modBtn.style.borderColor = on ? 'rgba(74, 222, 128, 0.45)' : 'rgba(248, 113, 113, 0.35)';
      modBtn.style.background = on ? 'rgba(34, 197, 94, 0.16)' : 'rgba(239, 68, 68, 0.14)';
      modBtn.style.color = on ? '#bbf7d0' : '#fecaca';
      modBtn.innerHTML = `<span style="width:7px;height:7px;border-radius:9999px;background:${on ? '#4ade80' : '#f87171'};box-shadow:${on ? '0 0 8px #4ade80' : 'none'};"></span><span>${on ? t(lang, 'modOn') : t(lang, 'modOff')}</span>`;
    }
    const viBtn = document.getElementById('agy-wp-lang-vi');
    const enBtn = document.getElementById('agy-wp-lang-en');
    if (viBtn && enBtn) {
      viBtn.style.background = lang === 'vi' ? 'rgba(255,255,255,0.18)' : 'transparent';
      viBtn.style.color = lang === 'vi' ? '#ffffff' : '#a1a1aa';
      viBtn.style.fontWeight = lang === 'vi' ? '600' : '400';
      enBtn.style.background = lang === 'en' ? 'rgba(255,255,255,0.18)' : 'transparent';
      enBtn.style.color = lang === 'en' ? '#ffffff' : '#a1a1aa';
      enBtn.style.fontWeight = lang === 'en' ? '600' : '400';
    }

    const hasActiveMedia = Boolean((st.wpMode === 'video' && st.customVideo) || (st.wpMode === 'image' && st.customWp));

    container.innerHTML = `
      <div id="agy-wp-scroll" style="padding:14px 18px 24px 18px;max-width:650px;margin:0 auto;color:#f4f4f5;">
        <div id="agy-wp-dropzone" style="border:1px solid ${mainTheme.borderColor};background:${mainTheme.cardBg || 'rgba(15,20,34,0.82)'};border-radius:12px;padding:12px 14px;margin-bottom:14px;display:flex;flex-direction:column;gap:10px;transition:border-color 0.18s ease, box-shadow 0.18s ease;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
            <div style="font-size:11.5px;color:#a1a1aa;flex:1;min-width:180px;">${t(lang, 'subtitle')}</div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <button id="agy-wp-upload-btn" type="button" class="agy-wp-btn-anim" style="height:27px;padding:0 11px;border-radius:7px;background:${mainTheme.glow};border:1px solid ${mainTheme.borderColor};color:#ffffff;font-size:11.5px;font-weight:600;cursor:pointer;white-space:nowrap;display:inline-flex;align-items:center;gap:5px;">
                <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/></svg>
                <span>${t(lang, 'uploadBtn')}</span>
              </button>
              <input id="agy-wp-upload" type="file" accept="image/*,video/*,.avif,.webp,.webm,.mov" tabindex="-1" style="position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;" />
            </div>
          </div>

          <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;">
            <div style="background:rgba(0,0,0,0.26);border:1px solid rgba(255,255,255,0.08);border-radius:8px;padding:8px 10px;display:flex;flex-direction:column;gap:6px;min-width:0;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                <span style="font-size:11.5px;font-weight:500;color:#e4e4e7;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${t(lang, 'dim')}</span>
                <span id="agy-wp-dim-val" style="font-size:11px;font-variant-numeric:tabular-nums;color:${mainTheme.primary};font-weight:600;">${st.dimming}%</span>
              </div>
              <input id="agy-wp-dim" type="range" min="0" max="90" value="${st.dimming}" style="width:100%;min-width:0;margin:0;cursor:pointer;accent-color:#ffffff;height:4px;" />
            </div>
            <div style="background:rgba(0,0,0,0.26);border:1px solid rgba(255,255,255,0.08);border-radius:8px;padding:8px 10px;display:flex;flex-direction:column;gap:6px;min-width:0;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                <span style="font-size:11.5px;font-weight:500;color:#e4e4e7;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${t(lang, 'chatOverlay')}</span>
                <span id="agy-wp-chat-val" style="font-size:11px;font-variant-numeric:tabular-nums;color:${mainTheme.primary};font-weight:600;">${st.chatOverlay}%</span>
              </div>
              <input id="agy-wp-chat-overlay" type="range" min="0" max="95" value="${st.chatOverlay}" style="width:100%;min-width:0;margin:0;cursor:pointer;accent-color:${mainTheme.primary};height:4px;" />
            </div>
          </div>

          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
            <span id="agy-wp-status" style="font-size:11px;color:#93c5fd;"></span>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <button id="agy-wp-export-btn" type="button" class="agy-wp-btn-anim" style="height:25px;padding:0 9px;border-radius:6px;background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.15);color:#f4f4f5;font-size:11px;cursor:pointer;">${t(lang, 'exportJson')}</button>
              <button id="agy-wp-import-toggle" type="button" class="agy-wp-btn-anim" style="height:25px;padding:0 9px;border-radius:6px;background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.15);color:#f4f4f5;font-size:11px;cursor:pointer;">${t(lang, 'importJson')}</button>
              <button id="agy-wp-reset-btn" type="button" class="agy-wp-btn-anim" style="height:25px;padding:0 9px;border-radius:6px;background:rgba(239,68,68,0.14);border:1px solid rgba(239,68,68,0.35);color:#fca5a5;font-size:11px;cursor:pointer;">${t(lang, 'reset')}</button>
            </div>
          </div>

          <div style="font-size:10.5px;color:#71717a;">${t(lang, 'dropHint')}</div>

          <div id="agy-wp-import-box" style="display:none;flex-direction:column;gap:6px;padding-top:6px;border-top:1px solid rgba(255,255,255,0.08);">
            <textarea id="agy-wp-import-text" rows="3" placeholder='{"themeName":"Midnight Obsidian","autoColor":true,"dimming":35,"chatOverlay":35}' style="width:100%;box-sizing:border-box;background:rgba(0,0,0,0.38);color:#f4f4f5;border:1px solid ${mainTheme.borderColor};border-radius:7px;padding:7px 9px;font-family:monospace;font-size:11.5px;resize:vertical;"></textarea>
            <div style="display:flex;justify-content:flex-end;align-items:center;gap:6px;">
              <span id="agy-wp-import-msg" style="font-size:11px;color:#fca5a5;"></span>
              <button id="agy-wp-import-apply" type="button" class="agy-wp-btn-anim" style="padding:4px 10px;border-radius:6px;background:${mainTheme.primary};color:#090d16;font-weight:600;font-size:11px;border:none;cursor:pointer;">${t(lang, 'applyJson')}</button>
            </div>
          </div>
        </div>

        <div id="agy-wp-library-section" style="margin-bottom:14px;"></div>

        <div style="border:1px solid rgba(255,255,255,0.10);background:rgba(0,0,0,0.20);border-radius:12px;padding:12px 14px;display:flex;flex-direction:column;gap:10px;">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:8px;">
            <div>
              <div style="font-size:13.5px;font-weight:600;color:#ffffff;margin-bottom:1px;">${t(lang, 'themeStyleTitle')}</div>
              <div style="font-size:11.5px;color:#a1a1aa;">${t(lang, 'themeStyleDesc')}</div>
            </div>
            <button id="agy-wp-auto-color-btn" type="button" class="agy-wp-btn-anim" title="${t(lang, 'autoSyncHint')}" style="height:27px;padding:0 10px;border-radius:9999px;border:1px solid ${st.autoColor ? mainTheme.primary : 'rgba(255,255,255,0.18)'};background:${st.autoColor ? mainTheme.glow : 'rgba(255,255,255,0.06)'};color:${st.autoColor ? '#ffffff' : '#d4d4d8'};font-size:11.5px;font-weight:${st.autoColor ? '600' : '500'};cursor:pointer;display:inline-flex;align-items:center;gap:6px;white-space:nowrap;">
              <span style="display:inline-flex;align-items:center;gap:3px;">
                <span style="width:8px;height:8px;border-radius:9999px;background:${mainTheme.primary};box-shadow:0 0 6px ${mainTheme.primary};"></span>
                <span style="width:8px;height:8px;border-radius:9999px;background:${mainTheme.secondary || mainTheme.primary};"></span>
              </span>
              <span>${t(lang, 'autoSyncLabel')}</span>
              ${st.autoColor ? '<span style="font-size:10.5px;opacity:0.9;">✓</span>' : ''}
            </button>
          </div>

          ${st.autoColor && !hasActiveMedia ? `<div style="font-size:11px;color:#fde68a;background:rgba(251,191,36,0.10);border:1px solid rgba(251,191,36,0.28);border-radius:7px;padding:6px 9px;">${t(lang, 'autoSyncNeedMedia')}</div>` : ''}

          <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;">
            ${THEME_KEYS.map((name) => {
              const th = THEMES[name];
              const isSelected = !st.autoColor && name === st.themeName;
              const modeTag = th.isLight ? t(lang, 'lightTag') : t(lang, 'darkTag');
              return `
                <div class="agy-wp-preset-card agy-wp-card-anim" data-name="${escapeHtml(name)}" style="border-radius:10px;border:${isSelected ? '1.5px solid #f4f4f5' : '1px solid rgba(255,255,255,0.12)'};background:rgba(14,16,24,0.82);overflow:hidden;cursor:pointer;display:flex;flex-direction:column;">
                  <div style="height:50px;width:100%;background:${th.pureBg || th.bg};position:relative;display:flex;align-items:center;justify-content:space-between;padding:6px 10px;gap:8px;">
                    <div style="display:flex;flex-direction:column;gap:3px;min-width:0;">
                      <span style="font-size:12px;font-weight:600;color:${th.isLight ? '#0f172a' : '#fff'};text-shadow:${th.isLight ? 'none' : '0 1px 4px rgba(0,0,0,0.7)'};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(name)}</span>
                      <span style="font-size:9.5px;font-weight:600;width:fit-content;padding:1px 6px;border-radius:9999px;background:${th.isLight ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.14)'};color:${th.isLight ? '#0f172a' : '#f8fafc'};">${modeTag}</span>
                    </div>
                    <div style="padding:1px;border-radius:8px;background:${th.frameBg};box-shadow:0 2px 8px rgba(0,0,0,0.35),0 0 6px ${th.glow};flex-shrink:0;">
                      <div style="background:${th.bg};border:${th.innerBorder || '1px solid ' + th.borderColor};border-radius:7px;padding:3.5px 8px;font-size:10.5px;font-weight:500;color:${th.textColor};white-space:nowrap;">Hello ✨</div>
                    </div>
                  </div>
                  <div style="padding:6px 10px;display:flex;justify-content:space-between;align-items:center;gap:6px;">
                    <span style="font-size:11px;color:#a1a1aa;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(th.concept || '')}</span>
                    <div class="agy-wp-check-slot" style="flex-shrink:0;">${isSelected ? CHECK_SVG : ''}</div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>

          <div style="display:flex;flex-direction:column;gap:6px;padding-top:4px;border-top:1px solid rgba(255,255,255,0.08);">
            <div style="font-size:11.5px;font-weight:500;color:#d4d4d8;">${t(lang, 'composerRowLabel')}</div>
            <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;">
              ${Object.entries(INPUT_STYLES).map(([key, item]) => {
                const isSelected = key === st.inputStyle;
                const isLiquid = key === 'liquid_glass';
                const previewOuter = isLiquid
                  ? 'linear-gradient(155deg,rgba(255,255,255,0.68),rgba(255,255,255,0.14),rgba(255,255,255,0.44))'
                  : key === 'default'
                  ? 'rgba(255,255,255,0.16)'
                  : mainTheme.frameBg;
                const previewInner = isLiquid
                  ? 'linear-gradient(180deg,rgba(255,255,255,0.24),rgba(255,255,255,0.06) 55%,rgba(14,18,30,0.28))'
                  : key === 'default'
                  ? 'rgba(18,20,26,0.92)'
                  : (mainTheme.inputGlassBg || 'rgba(14,18,30,0.52)');
                return `
                  <button type="button" class="agy-wp-input-card agy-wp-card-anim" data-style="${key}" title="${item.desc[lang] || item.desc.en}" style="border-radius:9px;border:${isSelected ? '1.5px solid #f4f4f5' : '1px solid rgba(255,255,255,0.12)'};background:${isSelected ? 'rgba(255,255,255,0.10)' : 'rgba(14,16,24,0.72)'};padding:6px 7px;cursor:pointer;display:flex;flex-direction:column;gap:5px;text-align:left;min-width:0;">
                    <div style="padding:1.5px;border-radius:${isLiquid ? '8px' : '6px'};background:${previewOuter};width:100%;box-sizing:border-box;">
                      <div style="background:${previewInner};border-radius:${isLiquid ? '6.5px' : '5px'};height:15px;display:flex;align-items:center;justify-content:flex-end;padding:0 5px;${isLiquid ? 'box-shadow:inset 0 1px 1px rgba(255,255,255,0.42);' : ''}">
                        <span style="width:9px;height:3.5px;border-radius:9999px;background:${isLiquid ? '#ffffff' : mainTheme.primary};"></span>
                      </div>
                    </div>
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;width:100%;">
                      <span style="font-size:11px;font-weight:${isSelected ? '600' : '500'};color:${isSelected ? '#ffffff' : '#d4d4d8'};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${item.label[lang] || item.label.en}</span>
                      ${isSelected ? `<span style="color:${mainTheme.primary};font-size:10.5px;flex-shrink:0;">✓</span>` : ''}
                    </div>
                  </button>
                `;
              }).join('')}
            </div>
          </div>
        </div>
      </div>
    `;

    const statusEl = container.querySelector('#agy-wp-status');
    const dimSlider = container.querySelector('#agy-wp-dim');
    const dimVal = container.querySelector('#agy-wp-dim-val');
    const chatSlider = container.querySelector('#agy-wp-chat-overlay');
    const chatVal = container.querySelector('#agy-wp-chat-val');
    const uploadBtn = container.querySelector('#agy-wp-upload-btn');
    const uploadInput = container.querySelector('#agy-wp-upload');
    const autoColorBtn = container.querySelector('#agy-wp-auto-color-btn');
    const dropzone = container.querySelector('#agy-wp-dropzone');
    const dialogEl = document.getElementById('agy-wp-modal-dialog');

    dimSlider.addEventListener('input', (e) => {
      const v = parseInt(e.target.value, 10);
      dimVal.textContent = `${v}%`;
      applyConfig({ dimming: v }, { debounceSave: true });
    });
    chatSlider.addEventListener('input', (e) => {
      const v = parseInt(e.target.value, 10);
      chatVal.textContent = `${v}%`;
      applyConfig({ chatOverlay: v }, { debounceSave: true });
    });

    autoColorBtn.addEventListener('click', () => {
      const next = !getState().autoColor;
      applyConfig({ autoColor: next, modEnabled: true });
      renderStudio(container);
      if (next) {
        setTimeout(() => { if (document.body.contains(container)) renderStudio(container); }, 220);
      }
    });

    async function handleFileSelection(file) {
      if (!file) return;
      const isVideo = (file.type && file.type.startsWith('video/')) || /\.(mp4|webm|mov)$/i.test(file.name || '');
      const kind = isVideo ? 'video' : 'image';
      if (statusEl) statusEl.textContent = isVideo ? t(lang, 'uploadingVid') : t(lang, 'uploadingImg');

      const preparedFile = isVideo ? file : await compressWallpaperImageFile(file, 2560);
      const uploaded = await uploadMediaToServer(preparedFile, isVideo ? 'custom.mp4' : 'custom.webp');
      let mediaUrl = uploaded && uploaded.url ? uploaded.url : '';
      const displayName = (uploaded && uploaded.name) || preparedFile.name || (isVideo ? 'Custom Video' : 'Custom Image');
      const sizeBytes = (uploaded && uploaded.size) || preparedFile.size || 0;

      if (!mediaUrl) {
        if (isVideo) {
          mediaUrl = URL.createObjectURL(preparedFile);
        } else {
          mediaUrl = await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => resolve('');
            reader.readAsDataURL(preparedFile);
          });
        }
      }

      if (!mediaUrl) {
        if (statusEl) statusEl.textContent = t(lang, 'uploadErr');
        return;
      }

      const nextList = upsertSavedMedia(kind, {
        url: mediaUrl,
        name: displayName,
        size: sizeBytes,
        addedAt: Date.now()
      });

      if (isVideo) {
        applyConfig({ wpMode: 'video', customVideo: mediaUrl, savedVideos: nextList, modEnabled: true });
      } else {
        applyConfig({ wpMode: 'image', customWp: mediaUrl, savedImages: nextList, modEnabled: true });
      }
      if (statusEl) statusEl.textContent = uploaded && uploaded.duplicate ? t(lang, 'uploadedDup') : t(lang, 'uploadedOk');
      renderLibrarySection();
      if (getState().autoColor) {
        setTimeout(() => { if (document.body.contains(container)) renderStudio(container); }, 350);
      }
    }

    async function triggerFilePicker() {
      if (typeof window.showOpenFilePicker === 'function') {
        try {
          const handles = await window.showOpenFilePicker({
            multiple: false,
            types: [{
              description: 'Images & Videos',
              accept: {
                'image/*': ['.jpg', '.jpeg', '.png', '.webp', '.avif', '.gif'],
                'video/*': ['.mp4', '.webm', '.mov']
              }
            }]
          });
          if (handles && handles[0]) {
            const file = await handles[0].getFile();
            await handleFileSelection(file);
          }
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
      }
      if (uploadInput) {
        if (typeof uploadInput.showPicker === 'function') {
          try {
            uploadInput.showPicker();
            return;
          } catch (e) {}
        }
        uploadInput.click();
      }
    }

    uploadBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      triggerFilePicker();
    });

    uploadInput.addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      uploadInput.value = '';
      await handleFileSelection(file);
    });

    const dragTarget = dialogEl || dropzone;
    if (dragTarget && !dragTarget.dataset.agyWpDragBound) {
      dragTarget.dataset.agyWpDragBound = '1';
      dragTarget.addEventListener('dragover', (e) => {
        e.preventDefault();
        const dz = document.getElementById('agy-wp-dropzone');
        if (dz) dz.style.borderColor = '#ffffff';
      });
      dragTarget.addEventListener('dragleave', (e) => {
        if (e.target === dragTarget) {
          const dz = document.getElementById('agy-wp-dropzone');
          if (dz) dz.style.borderColor = (getEffectiveTheme() || mainTheme).borderColor;
        }
      });
      dragTarget.addEventListener('drop', async (e) => {
        e.preventDefault();
        const dz = document.getElementById('agy-wp-dropzone');
        if (dz) dz.style.borderColor = (getEffectiveTheme() || mainTheme).borderColor;
        const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (file && typeof window.__AGY_WP_ON_DROP__ === 'function') {
          await window.__AGY_WP_ON_DROP__(file);
        }
      });
    }
    window.__AGY_WP_ON_DROP__ = handleFileSelection;

    async function deleteSavedMediaItem(kind, targetUrl) {
      const isVideo = kind === 'video';
      const base = window.__AGY_WP_MEDIA_URL__ ? String(window.__AGY_WP_MEDIA_URL__).replace(/\/+$/, '') : '';
      if (base && canonicalMediaKey(targetUrl).startsWith('user_media/')) {
        try {
          const resp = await fetch(`${base}/delete_media`, {
            method: 'POST',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ url: targetUrl })
          });
          if (resp.ok) {
            const info = await resp.json();
            if (info && info.media) {
              window.__AGY_WP_USER_MEDIA__ = info.media;
            }
          }
        } catch (err) {}
      }

      const nextList = removeSavedMediaFromStore(kind, targetUrl);
      const curSt = getState();
      const patch = isVideo ? { savedVideos: nextList } : { savedImages: nextList };
      if (isVideo && isSameMediaUrl(curSt.customVideo, targetUrl)) {
        patch.customVideo = '';
      } else if (!isVideo && isSameMediaUrl(curSt.customWp, targetUrl)) {
        patch.customWp = '';
      }
      applyConfig(patch);
      if (statusEl) statusEl.textContent = isVideo ? t(lang, 'deletedVid') : t(lang, 'deletedImg');
      renderLibrarySection();
    }

    function renderLibrarySection() {
      const host = container.querySelector('#agy-wp-library-section');
      if (!host) return;
      const curSt = getState();
      const allItems = [
        ...getMediaLibrary('image').map((it) => ({ ...it, kind: 'image' })),
        ...getMediaLibrary('video').map((it) => ({ ...it, kind: 'video' }))
      ].sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
      const activeCustom = curSt.wpMode === 'video' ? curSt.customVideo : curSt.customWp;

      const clearBtnHtml = activeCustom
        ? `<button id="agy-wp-clear-media" type="button" class="agy-wp-btn-anim" style="padding:3px 8px;border-radius:6px;background:rgba(255,255,255,0.07);border:1px solid rgba(255,255,255,0.16);color:#d4d4d8;font-size:11px;cursor:pointer;">${t(lang, 'clearWallpaper')}</button>`
        : '';

      if (allItems.length === 0) {
        host.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:7px;">
            <div style="font-size:13.5px;font-weight:600;color:#ffffff;">${t(lang, 'libraryAll')} (0)</div>
            ${clearBtnHtml}
          </div>
          <div id="agy-wp-empty-drop" class="agy-wp-card-anim" style="padding:14px;border-radius:10px;border:1px dashed rgba(255,255,255,0.20);background:rgba(0,0,0,0.22);color:#a1a1aa;font-size:11.5px;text-align:center;cursor:pointer;">
            ${t(lang, 'libraryEmptyAll')}
          </div>
        `;
        const emptyBox = host.querySelector('#agy-wp-empty-drop');
        if (emptyBox) {
          emptyBox.addEventListener('click', () => triggerFilePicker());
        }
      } else {
        const cardsHtml = allItems.map((item) => {
          const isVideo = item.kind === 'video';
          const resolvedUrl = resolveMediaUrl(item.url);
          const isSelected = isVideo
            ? (curSt.wpMode === 'video' && isSameMediaUrl(curSt.customVideo, item.url))
            : (curSt.wpMode !== 'video' && isSameMediaUrl(curSt.customWp, item.url));
          const displayName = item.name || deriveMediaName(item.url, isVideo ? 'Video' : 'Image');
          const sizeText = formatBytes(item.size);
          const previewInner = isVideo
            ? `<video class="agy-wp-vid-thumb" src="${escapeHtml(resolvedUrl)}#t=0.5" muted loop playsinline preload="metadata" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;pointer-events:none;"></video>
               <div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,0.12),rgba(14,12,12,0.86));pointer-events:none;"></div>
               <span style="position:absolute;top:6px;left:8px;z-index:3;font-size:9.5px;font-weight:600;padding:1.5px 5.5px;border-radius:9999px;background:rgba(15,23,42,0.78);border:1px solid rgba(56,189,248,0.35);color:#bae6fd;">${t(lang, 'savedVidTag')}</span>`
            : `<div style="position:absolute;inset:0;background-image:linear-gradient(180deg,rgba(0,0,0,0.12),rgba(14,12,12,0.86)),url('${sanitizeCssUrl(resolvedUrl)}');background-size:cover;background-position:center;pointer-events:none;"></div>
               <span style="position:absolute;top:6px;left:8px;z-index:3;font-size:9.5px;font-weight:600;padding:1.5px 5.5px;border-radius:9999px;background:rgba(15,23,42,0.78);border:1px solid rgba(251,191,36,0.35);color:#fde68a;">${t(lang, 'savedImgTag')}</span>`;

          return `
            <div class="agy-wp-media-card agy-wp-card-anim" data-url="${escapeHtml(item.url)}" data-kind="${item.kind}" style="border-radius:10px;border:${isSelected ? '1.5px solid #f4f4f5' : '1px solid rgba(255,255,255,0.12)'};background:rgba(14,16,24,0.82);overflow:hidden;cursor:pointer;display:flex;flex-direction:column;">
              <div style="height:58px;width:100%;position:relative;display:flex;align-items:flex-end;padding:6px 11px;background:rgba(18,20,28,0.9);">
                ${previewInner}
                <button type="button" class="agy-wp-del-btn agy-wp-btn-anim" data-url="${escapeHtml(item.url)}" data-kind="${item.kind}" title="${t(lang, 'deleteTitle')}" style="position:absolute;top:6px;right:6px;z-index:4;width:21px;height:21px;border-radius:9999px;border:1px solid rgba(255,255,255,0.22);background:rgba(10,12,18,0.74);color:#fca5a5;font-size:11px;display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0;">✕</button>
                <span style="position:relative;z-index:3;font-size:12px;font-weight:600;color:#fff;text-shadow:0 1px 4px rgba(0,0,0,0.85);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%;">${escapeHtml(displayName)}</span>
              </div>
              <div style="padding:6px 11px;display:flex;justify-content:space-between;align-items:center;">
                <span style="font-size:11px;color:#a1a1aa;">${sizeText || (isVideo ? t(lang, 'modeVideo') : t(lang, 'modeImage'))}</span>
                <div class="agy-wp-check-slot">${isSelected ? CHECK_SVG : ''}</div>
              </div>
            </div>
          `;
        }).join('');

        host.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:7px;">
            <div style="font-size:13.5px;font-weight:600;color:#ffffff;">${t(lang, 'libraryAll')} (${allItems.length})</div>
            ${clearBtnHtml}
          </div>
          <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px;">
            ${cardsHtml}
          </div>
        `;
      }

      const clearBtn = host.querySelector('#agy-wp-clear-media');
      if (clearBtn) {
        clearBtn.addEventListener('click', () => {
          applyConfig({ customWp: '', customVideo: '', wpMode: 'image' });
          renderLibrarySection();
        });
      }

      host.querySelectorAll('.agy-wp-media-card').forEach((card) => {
        const vidThumb = card.querySelector('.agy-wp-vid-thumb');
        if (vidThumb) {
          card.addEventListener('mouseenter', () => vidThumb.play().catch(() => {}));
          card.addEventListener('mouseleave', () => vidThumb.pause());
        }
        card.addEventListener('click', () => {
          const url = card.dataset.url || '';
          const kind = card.dataset.kind || 'image';
          if (!url) return;
          if (kind === 'video') {
            applyConfig({ wpMode: 'video', customVideo: url, modEnabled: true });
          } else {
            applyConfig({ wpMode: 'image', customWp: url, modEnabled: true });
          }
          renderStudio(container);
          if (getState().autoColor) {
            setTimeout(() => { if (document.body.contains(container)) renderStudio(container); }, 260);
          }
        });
      });

      host.querySelectorAll('.agy-wp-del-btn').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          e.preventDefault();
          const url = btn.dataset.url || '';
          const kind = btn.dataset.kind || 'image';
          if (url) deleteSavedMediaItem(kind, url);
        });
      });
    }

    const exportBtn = container.querySelector('#agy-wp-export-btn');
    const importToggle = container.querySelector('#agy-wp-import-toggle');
    const importBox = container.querySelector('#agy-wp-import-box');
    const importText = container.querySelector('#agy-wp-import-text');
    const importApply = container.querySelector('#agy-wp-import-apply');
    const importMsg = container.querySelector('#agy-wp-import-msg');

    exportBtn.addEventListener('click', () => {
      const json = JSON.stringify(getState(), null, 2);
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(json).then(() => {
          exportBtn.textContent = t(lang, 'copied');
          setTimeout(() => { exportBtn.textContent = t(lang, 'exportJson'); }, 1500);
        }).catch(() => {
          importBox.style.display = 'flex';
          importText.value = json;
          importText.select();
        });
      } else {
        importBox.style.display = 'flex';
        importText.value = json;
        importText.select();
      }
    });

    importToggle.addEventListener('click', () => {
      importBox.style.display = importBox.style.display === 'none' ? 'flex' : 'none';
      importMsg.textContent = '';
    });

    importApply.addEventListener('click', () => {
      try {
        const parsed = JSON.parse(importText.value.trim());
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('Config must be a JSON object');
        }
        const allowed = {};
        const keys = [
          'themeName', 'bubbleName', 'inputStyle', 'dimming', 'chatOverlay',
          'modEnabled', 'wpMode', 'autoColor',
          'customWp', 'customVideo', 'savedImages', 'savedVideos', 'lang'
        ];
        keys.forEach((k) => {
          if (parsed[k] !== undefined) allowed[k] = parsed[k];
        });
        applyConfig(allowed);
        renderStudio(container);
      } catch (err) {
        importMsg.textContent = t(lang, 'invalidJson') + err.message;
      }
    });

    container.querySelector('#agy-wp-reset-btn').addEventListener('click', () => {
      [
        STORAGE_THEME, STORAGE_BUBBLE, STORAGE_INPUT, STORAGE_DIMMING,
        STORAGE_CHAT_OVERLAY, STORAGE_MOD_ENABLED,
        STORAGE_WP_MODE, STORAGE_CUSTOM_WP,
        STORAGE_CUSTOM_VIDEO, STORAGE_AUTO_COLOR
      ].forEach((k) => localStorage.removeItem(k));
      applyConfig({
        themeName: DEFAULT_THEME_KEY,
        bubbleName: DEFAULT_THEME_KEY,
        inputStyle: 'glass',
        dimming: 35,
        chatOverlay: 35,
        modEnabled: true,
        wpMode: 'image',
        autoColor: false,
        customWp: '',
        customVideo: ''
      });
      renderStudio(container);
    });

    container.querySelectorAll('.agy-wp-preset-card').forEach((card) => {
      card.addEventListener('click', () => {
        const name = card.dataset.name;
        applyConfig({ themeName: name, bubbleName: name, autoColor: false, modEnabled: true });
        renderStudio(container);
      });
    });

    container.querySelectorAll('.agy-wp-input-card').forEach((card) => {
      card.addEventListener('click', () => {
        const styleKey = card.dataset.style;
        applyConfig({ inputStyle: styleKey });
        renderStudio(container);
      });
    });

    renderLibrarySection();

    (async () => {
      const base = window.__AGY_WP_MEDIA_URL__ ? String(window.__AGY_WP_MEDIA_URL__).replace(/\/+$/, '') : '';
      if (!base) return;
      try {
        const resp = await fetch(`${base}/user_media_list`);
        if (!resp.ok) return;
        const info = await resp.json();
        if (info && info.ok) {
          window.__AGY_WP_USER_MEDIA__ = {
            images: Array.isArray(info.images) ? info.images : [],
            videos: Array.isArray(info.videos) ? info.videos : []
          };
          if (document.body.contains(container)) {
            renderLibrarySection();
          }
        }
      } catch (err) {}
    })();
  }

  return openModal();
};
