(() => {
  const THEMES = /*__THEMES_PLACEHOLDER__*/{};
  const BUILD_VER = /*__BUILD_VER_PLACEHOLDER__*/"dev";
  const THEME_KEYS = Object.keys(THEMES);
  const DEFAULT_THEME_KEY = THEME_KEYS[0] || 'Midnight Obsidian';

  if (window.__AGY_WP_MOD_VER__ !== BUILD_VER) {
    window.__AGY_WP_MOD_VER__ = BUILD_VER;
    window.__AGY_WP_LOADED_MODS__ = {};
    if (window.__AGY_WP_PALETTE_CACHE__ instanceof Map) window.__AGY_WP_PALETTE_CACHE__.clear();
  }

  function loadLazyModule(name) {
    const mods = window.__AGY_WP_LOADED_MODS__ || (window.__AGY_WP_LOADED_MODS__ = {});
    const globalKey = `__AGY_WP_LAZY_${name.toUpperCase()}__`;
    if (mods[name] === true && typeof window[globalKey] === 'function') {
      return Promise.resolve(window[globalKey]);
    }
    if (mods[name] && typeof mods[name].then === 'function') {
      return mods[name];
    }
    const base = window.__AGY_WP_MEDIA_URL__
      ? String(window.__AGY_WP_MEDIA_URL__).replace(/\/+$/, '')
      : '';
    if (!base) {
      return Promise.reject(new Error(`Media server base unavailable for lazy module: ${name}`));
    }
    const promise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = `${base}/engine/${name}.js?v=${encodeURIComponent(BUILD_VER)}`;
      s.async = true;
      s.onload = () => {
        s.remove();
        mods[name] = true;
        resolve(window[globalKey]);
      };
      s.onerror = () => {
        s.remove();
        delete mods[name];
        reject(new Error(`Failed to load lazy module: ${name}`));
      };
      (document.head || document.documentElement).appendChild(s);
    });
    mods[name] = promise;
    return promise;
  }

  const STORAGE_THEME = 'agy_wp_theme_v1';
  const STORAGE_BUBBLE = 'agy_wp_bubble_v1';
  const STORAGE_INPUT = 'agy_wp_input_v1';
  const STORAGE_BRIGHTNESS = 'agy_wp_brightness_v1';
  const STORAGE_CHAT_BLUR = 'agy_wp_chat_blur_v1';
  const STORAGE_MOD_ENABLED = 'agy_wp_mod_enabled_v1';
  const STORAGE_WP_MODE = 'agy_wp_mode_v1';
  const STORAGE_CUSTOM_WP = 'agy_wp_custom_wp_v1';
  const STORAGE_CUSTOM_VIDEO = 'agy_wp_custom_video_v1';
  const STORAGE_SAVED_IMAGES = 'agy_wp_saved_images_v1';
  const STORAGE_SAVED_VIDEOS = 'agy_wp_saved_videos_v1';
  const STORAGE_LANG = 'agy_wp_lang_v1';
  const STORAGE_AUTO_COLOR = 'agy_wp_auto_color_v1';
  const AMBIENT_BLUR_PX = 10;

  function compactCss(css) {
    return css
      .replace(/\s*\n\s*/g, ' ')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\s*([{};,])\s*/g, '$1')
      .replace(/:\s+/g, ':')
      .replace(/;}/g, '}')
      .trim();
  }

  const CHECK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;

  const INPUT_STYLES = {
    default: {
      label: { en: 'Default', vi: 'Mặc định' },
      desc: { en: 'Clean native-style composer frame', vi: 'Khung nhập gọn gàng theo kiểu mặc định' }
    },
    glass: {
      label: { en: 'Glass', vi: 'Kính trong' },
      desc: { en: 'Translucent glass composer showing more background', vi: 'Khung kính mờ thoáng để lộ nền rõ hơn' }
    },
    liquid_glass: {
      label: { en: 'Liquid Glass', vi: 'Liquid Glass' },
      desc: { en: 'Luminous sheer glass with specular highlight rim', vi: 'Kính trong suốt ánh nổi với viền phản sáng mềm' }
    }
  };

  function clampInt(val, min, max, fallback) {
    const n = parseInt(val, 10);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function detectUiLang() {
    try {
      const saved = localStorage.getItem(STORAGE_LANG);
      if (saved === 'vi' || saved === 'en') return saved;
    } catch (e) {}
    const initLang = window.__AGY_WP_INITIAL_CONFIG__ && window.__AGY_WP_INITIAL_CONFIG__.lang;
    if (initLang === 'vi' || initLang === 'en') return initLang;
    const htmlLang = (document.documentElement && document.documentElement.lang) || '';
    if (/^vi\b/i.test(htmlLang)) return 'vi';
    const navText = (
      (document.querySelector('[data-testid="sidebar-navigation-items"]') || document.querySelector('.bg-sidebar'))?.textContent || ''
    ).toLowerCase();
    if (/h[ộo]i\s*tho[ạa]i\s*m[ớo]i|t[ựư]\s*đ[ộo]ng\s*h[óo]a|d[ựư]\s*[áa]n|c[àa]i\s*đ[ặa]t|t[uùỳ]y\s*ch[iỉ]nh/.test(navText)) {
      return 'vi';
    }
    return 'en';
  }

  function canonicalMediaKey(urlStr) {
    if (!urlStr) return '';
    const s = String(urlStr).trim();
    if (!s) return '';
    const match = s.match(/(?:^|\/)(user_media\/[^?#]+)/i);
    if (match) {
      try {
        return 'user_media/' + decodeURIComponent(match[1].slice('user_media/'.length));
      } catch (e) {
        return match[1];
      }
    }
    return s;
  }

  function isSameMediaUrl(a, b) {
    const ka = canonicalMediaKey(a);
    const kb = canonicalMediaKey(b);
    return Boolean(ka && kb && ka === kb);
  }

  function deriveMediaName(urlOrName, fallback = 'Custom Media') {
    if (!urlOrName) return fallback;
    const s = String(urlOrName).trim();
    if (!s || s.startsWith('data:')) return fallback;
    const key = canonicalMediaKey(s);
    const tail = key.split('/').pop() || '';
    const cleaned = tail.replace(/^\d{10,}_/, '').trim();
    return cleaned || fallback;
  }

  function normalizeSavedMediaList(list, fallbackLabel) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    for (const raw of list) {
      const url = typeof raw === 'string' ? raw.trim() : (raw && typeof raw.url === 'string' ? raw.url.trim() : '');
      if (!url) continue;
      const key = canonicalMediaKey(url);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const name = (raw && typeof raw.name === 'string' && raw.name.trim())
        ? raw.name.trim()
        : deriveMediaName(url, fallbackLabel);
      const addedAt = (raw && Number.isFinite(Number(raw.addedAt))) ? Number(raw.addedAt) : 0;
      const size = (raw && Number.isFinite(Number(raw.size))) ? Number(raw.size) : 0;
      out.push({ url, name, size, addedAt });
    }
    return out;
  }

  function readStoredMediaList(storageKey, initList, fallbackLabel) {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw !== null) {
        return normalizeSavedMediaList(JSON.parse(raw), fallbackLabel);
      }
    } catch (e) {}
    return normalizeSavedMediaList(initList, fallbackLabel);
  }

  function mediaKindMeta(kind) {
    if (kind === 'video') {
      return {
        bucket: 'videos',
        storageKey: STORAGE_SAVED_VIDEOS,
        initListKey: 'savedVideos',
        activeStorageKey: STORAGE_CUSTOM_VIDEO,
        activeInitKey: 'customVideo',
        fallbackLabel: 'Custom Video'
      };
    }
    return {
      bucket: 'images',
      storageKey: STORAGE_SAVED_IMAGES,
      initListKey: 'savedImages',
      activeStorageKey: STORAGE_CUSTOM_WP,
      activeInitKey: 'customWp',
      fallbackLabel: 'Custom Image'
    };
  }

  function getMediaLibrary(kind, initOverride, activeCustomOverride) {
    const meta = mediaKindMeta(kind);
    const init = initOverride || window.__AGY_WP_INITIAL_CONFIG__ || {};
    const stored = readStoredMediaList(meta.storageKey, init[meta.initListKey], meta.fallbackLabel);

    const serverMedia = window.__AGY_WP_USER_MEDIA__;
    const hasServerList = Boolean(serverMedia && Array.isArray(serverMedia[meta.bucket]));
    const diskList = hasServerList ? normalizeSavedMediaList(serverMedia[meta.bucket], meta.fallbackLabel) : [];

    const byKey = new Map();
    if (hasServerList) {
      const diskByKey = new Map();
      diskList.forEach((it) => diskByKey.set(canonicalMediaKey(it.url), it));
      stored.forEach((it) => {
        const key = canonicalMediaKey(it.url);
        if (key.startsWith('user_media/')) {
          const diskMatch = diskByKey.get(key);
          if (diskMatch) {
            byKey.set(key, {
              url: diskMatch.url,
              name: it.name || diskMatch.name,
              size: diskMatch.size || it.size || 0,
              addedAt: Math.max(it.addedAt || 0, diskMatch.addedAt || 0)
            });
          }
        } else {
          byKey.set(key, it);
        }
      });
      diskList.forEach((it) => {
        const key = canonicalMediaKey(it.url);
        if (!byKey.has(key)) byKey.set(key, it);
      });
    } else {
      stored.forEach((it) => byKey.set(canonicalMediaKey(it.url), it));
    }

    const activeUrl = activeCustomOverride !== undefined
      ? activeCustomOverride
      : (localStorage.getItem(meta.activeStorageKey) ?? init[meta.activeInitKey] ?? '');
    if (activeUrl) {
      const activeKey = canonicalMediaKey(activeUrl);
      if (activeKey && !byKey.has(activeKey)) {
        if (!hasServerList || !activeKey.startsWith('user_media/')) {
          byKey.set(activeKey, {
            url: activeUrl,
            name: deriveMediaName(activeUrl, meta.fallbackLabel),
            size: 0,
            addedAt: Date.now()
          });
        }
      }
    }

    return Array.from(byKey.values()).sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
  }

  function upsertSavedMedia(kind, item) {
    if (!item || !item.url) return getMediaLibrary(kind);
    const meta = mediaKindMeta(kind);
    const current = getMediaLibrary(kind);
    const key = canonicalMediaKey(item.url);
    const filtered = current.filter((it) => canonicalMediaKey(it.url) !== key);
    const nextItem = {
      url: item.url,
      name: (item.name && String(item.name).trim()) || deriveMediaName(item.url, meta.fallbackLabel),
      size: Number.isFinite(Number(item.size)) ? Number(item.size) : 0,
      addedAt: item.addedAt || Date.now()
    };
    const next = [nextItem, ...filtered];
    try {
      localStorage.setItem(meta.storageKey, JSON.stringify(next));
    } catch (e) {}
    if (window.__AGY_WP_USER_MEDIA__ && key.startsWith('user_media/')) {
      const arr = Array.isArray(window.__AGY_WP_USER_MEDIA__[meta.bucket]) ? window.__AGY_WP_USER_MEDIA__[meta.bucket] : [];
      window.__AGY_WP_USER_MEDIA__[meta.bucket] = [nextItem, ...arr.filter((it) => canonicalMediaKey(it.url) !== key)];
    }
    invalidateStateCache();
    return next;
  }

  function removeSavedMediaFromStore(kind, url) {
    const meta = mediaKindMeta(kind);
    const key = canonicalMediaKey(url);
    const next = getMediaLibrary(kind).filter((it) => canonicalMediaKey(it.url) !== key);
    try {
      localStorage.setItem(meta.storageKey, JSON.stringify(next));
    } catch (e) {}
    if (window.__AGY_WP_USER_MEDIA__ && Array.isArray(window.__AGY_WP_USER_MEDIA__[meta.bucket])) {
      window.__AGY_WP_USER_MEDIA__[meta.bucket] = window.__AGY_WP_USER_MEDIA__[meta.bucket].filter(
        (it) => canonicalMediaKey(it.url) !== key
      );
    }
    invalidateStateCache();
    return next;
  }

  function invalidateStateCache() {
    window.__AGY_WP_STATE_CACHE__ = null;
  }

  function getState() {
    if (window.__AGY_WP_STATE_CACHE__) {
      return window.__AGY_WP_STATE_CACHE__;
    }
    const init = window.__AGY_WP_INITIAL_CONFIG__ || {};
    const rawTheme = localStorage.getItem(STORAGE_THEME) || init.themeName || DEFAULT_THEME_KEY;
    const themeName = THEMES[rawTheme] ? rawTheme : DEFAULT_THEME_KEY;
    const rawBubble = localStorage.getItem(STORAGE_BUBBLE) || init.bubbleName || themeName;
    const bubbleName = THEMES[rawBubble] ? rawBubble : themeName;
    const rawInput = localStorage.getItem(STORAGE_INPUT) || init.inputStyle || 'glass';
    const inputStyle = INPUT_STYLES[rawInput] ? rawInput : 'glass';
    const rawBrightness = localStorage.getItem(STORAGE_BRIGHTNESS) ?? init.brightness;
    const brightness = clampInt(rawBrightness, 0, 100, 75);
    const rawChatBlur = localStorage.getItem(STORAGE_CHAT_BLUR) ?? init.chatBlur;
    const chatBlur = clampInt(rawChatBlur, 0, 100, 0);
    const storedMod = localStorage.getItem(STORAGE_MOD_ENABLED);
    const modEnabled = storedMod !== null
      ? storedMod !== 'false'
      : (init.modEnabled !== undefined ? Boolean(init.modEnabled) : (init.wpEnabled !== undefined ? Boolean(init.wpEnabled) : true));
    const storedMode = localStorage.getItem(STORAGE_WP_MODE);
    const wpMode = (storedMode === 'video' || storedMode === 'image')
      ? storedMode
      : (init.wpMode === 'video' ? 'video' : 'image');
    const rawCustomWp = localStorage.getItem(STORAGE_CUSTOM_WP);
    const customWp = rawCustomWp !== null ? rawCustomWp : (init.customWp || '');
    const rawCustomVid = localStorage.getItem(STORAGE_CUSTOM_VIDEO);
    const customVideo = rawCustomVid !== null ? rawCustomVid : (init.customVideo || '');
    const savedImages = getMediaLibrary('image', init, customWp);
    const savedVideos = getMediaLibrary('video', init, customVideo);
    const lang = detectUiLang();
    const autoColor = localStorage.getItem(STORAGE_AUTO_COLOR) !== null
      ? localStorage.getItem(STORAGE_AUTO_COLOR) === 'true'
      : Boolean(init.autoColor);

    const cached = {
      themeName,
      bubbleName,
      inputStyle,
      brightness,
      chatBlur,
      modEnabled,
      wpEnabled: modEnabled,
      wpMode,
      customWp,
      customVideo,
      savedImages,
      savedVideos,
      lang,
      autoColor
    };
    window.__AGY_WP_STATE_CACHE__ = cached;
    return cached;
  }

  function resolveMediaUrl(relOrAbs) {
    if (!relOrAbs) return '';
    const s = String(relOrAbs).trim();
    if (!s) return '';
    const base = (typeof window !== 'undefined' && window.__AGY_WP_MEDIA_URL__)
      ? String(window.__AGY_WP_MEDIA_URL__).replace(/\/+$/, '')
      : '';
    const localMediaMatch = s.match(/^https?:\/\/127\.0\.0\.1:\d+\/(user_media\/.+)$/i);
    if (localMediaMatch) {
      return base ? `${base}/${localMediaMatch[1]}` : s;
    }
    if (/^(https?:|data:|blob:|file:)/i.test(s)) return s;
    const cleanRel = s.replace(/^\.\//, '').replace(/^\/+/, '');
    return base ? `${base}/${cleanRel}` : `./${cleanRel}`;
  }

  function sanitizeCssUrl(u) {
    return String(u || '').replace(/["\\()\r\n]/g, (ch) => encodeURIComponent(ch));
  }

  const MAX_BLOB_CACHE = 16;
  const MAX_BLUR_CACHE = 4;

  function toShortBlobUrl(uri) {
    if (!uri || !uri.startsWith('data:') || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      return uri;
    }
    const cache = window.__AGY_WP_BLOB_CACHE__ instanceof Map
      ? window.__AGY_WP_BLOB_CACHE__
      : (window.__AGY_WP_BLOB_CACHE__ = new Map());
    const key = `${uri.slice(0, 80)}|${uri.length}|${uri.slice(-24)}`;
    const existing = cache.get(key);
    if (existing) {
      cache.delete(key);
      cache.set(key, existing);
      return existing;
    }
    try {
      const comma = uri.indexOf(',');
      if (comma === -1) return uri;
      const meta = uri.slice(5, comma);
      const dataPart = uri.slice(comma + 1);
      const mime = (meta.split(';')[0] || 'application/octet-stream').trim();
      let blob;
      if (meta.includes(';base64')) {
        const bin = atob(dataPart);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        blob = new Blob([bytes], { type: mime });
      } else {
        blob = new Blob([decodeURIComponent(dataPart)], { type: mime });
      }
      const objUrl = URL.createObjectURL(blob);
      cache.set(key, objUrl);
      while (cache.size > MAX_BLOB_CACHE) {
        const oldestKey = cache.keys().next().value;
        const oldUrl = cache.get(oldestKey);
        cache.delete(oldestKey);
        if (oldUrl && oldUrl.startsWith('blob:')) {
          try { URL.revokeObjectURL(oldUrl); } catch (e) {}
        }
      }
      return objUrl;
    } catch (e) {
      return uri;
    }
  }

  function revokeAllBlobs() {
    if (window.__AGY_WP_BLOB_CACHE__ instanceof Map) {
      for (const u of window.__AGY_WP_BLOB_CACHE__.values()) {
        if (typeof u === 'string' && u.startsWith('blob:')) {
          try { URL.revokeObjectURL(u); } catch (e) {}
        }
      }
      window.__AGY_WP_BLOB_CACHE__.clear();
    }
    if (window.__AGY_WP_BLUR_CACHE__ instanceof Map) {
      for (const u of window.__AGY_WP_BLUR_CACHE__.values()) {
        if (typeof u === 'string' && u.startsWith('blob:')) {
          try { URL.revokeObjectURL(u); } catch (e) {}
        }
      }
      window.__AGY_WP_BLUR_CACHE__.clear();
    } else {
      window.__AGY_WP_BLUR_CACHE__ = new Map();
    }
  }

  function persistConfig(st, debounce = false) {
    if (window.__AGY_WP_SAVE_TIMER__) {
      clearTimeout(window.__AGY_WP_SAVE_TIMER__);
      window.__AGY_WP_SAVE_TIMER__ = 0;
    }
    const flush = () => {
      if (typeof window.agyWpSaveConfig === 'function') {
        try {
          window.agyWpSaveConfig(JSON.stringify(st));
        } catch (e) {}
      }
    };
    if (debounce) {
      window.__AGY_WP_SAVE_TIMER__ = setTimeout(() => {
        window.__AGY_WP_SAVE_TIMER__ = 0;
        flush();
      }, 200);
    } else {
      flush();
    }
  }

  function findActiveShell() {
    const all = Array.from(document.querySelectorAll('.agy-shell'));
    if (all.length <= 1) return all[0] || null;
    let best = all[0];
    let bestArea = 0;
    for (const el of all) {
      const r = el.getBoundingClientRect();
      const area = r.width * r.height;
      if (area > bestArea) {
        bestArea = area;
        best = el;
      }
    }
    return best;
  }

  function findChatBody() {
    const shell = findActiveShell();
    if (!shell) return null;
    const body = shell.querySelector('[data-main-content-body="true"]');
    if (!body) return null;
    if (body.hasAttribute('data-agy-management-page') || body.querySelector('[data-agy-management-page]')) return null;
    return body;
  }

  function flushMetricsStyle() {
    const ms = window.__AGY_WP_METRICS_STATE__ || (window.__AGY_WP_METRICS_STATE__ = {
      ambientBg: '',
      holeClip: ''
    });
    let css = '';
    if (ms.ambientBg) {
      css += `.agy-shell{--agy-wp-ambient-bg:${ms.ambientBg};background-image:${ms.ambientBg}!important;background-size:cover!important;background-position:center center!important;background-repeat:no-repeat!important;}`;
    }
    if (ms.holeClip) {
      css += `body[data-has-browser-hole="true"] .agy-shell[data-agy-wp-hole-active="1"]{background:transparent!important;background-image:none!important;}body[data-has-browser-hole="true"] .agy-shell[data-agy-wp-hole-active="1"]::before{clip-path:${ms.holeClip}!important;}`;
    }
    if (css === window.__AGY_WP_LAST_METRICS_CSS__) return;
    window.__AGY_WP_LAST_METRICS_CSS__ = css;
    let el = document.getElementById('agy-wp-metrics');
    if (!el) {
      el = document.createElement('style');
      el.id = 'agy-wp-metrics';
      (document.head || document.documentElement).appendChild(el);
    }
    el.textContent = css;
  }

  function putBlurCache(key, val) {
    if (!(window.__AGY_WP_BLUR_CACHE__ instanceof Map)) {
      window.__AGY_WP_BLUR_CACHE__ = new Map();
    }
    const cache = window.__AGY_WP_BLUR_CACHE__;
    if (cache.has(key)) cache.delete(key);
    cache.set(key, val);
    while (cache.size > MAX_BLUR_CACHE) {
      const oldestKey = cache.keys().next().value;
      const oldVal = cache.get(oldestKey);
      cache.delete(oldestKey);
      if (typeof oldVal === 'string' && oldVal.startsWith('blob:')) {
        try { URL.revokeObjectURL(oldVal); } catch (e) {}
      }
    }
  }

  // Offscreen canvas pre-baked ambient blur for outer shell (sidebar + header outside chat pane; 0 live backdrop-filter blur)
  function syncAmbientBlur(srcUrl, darknessAlpha, tintBg, deferMs = 0) {
    if (window.__AGY_WP_BLUR_TIMER__) {
      clearTimeout(window.__AGY_WP_BLUR_TIMER__);
      window.__AGY_WP_BLUR_TIMER__ = 0;
    }
    const ms = window.__AGY_WP_METRICS_STATE__ || (window.__AGY_WP_METRICS_STATE__ = { ambientBg: '', holeClip: '' });
    if (!srcUrl) {
      window.__AGY_WP_BLUR_GEN__ = (window.__AGY_WP_BLUR_GEN__ || 0) + 1;
      ms.ambientBg = '';
      flushMetricsStyle();
      return;
    }
    if (!(window.__AGY_WP_BLUR_CACHE__ instanceof Map)) {
      window.__AGY_WP_BLUR_CACHE__ = new Map();
    }
    const cache = window.__AGY_WP_BLUR_CACHE__;
    const key = `${srcUrl.slice(0, 64)}|${srcUrl.length}|${darknessAlpha.toFixed(3)}|${tintBg}|${AMBIENT_BLUR_PX}`;
    const cached = cache.get(key);
    if (cached) {
      putBlurCache(key, cached);
      ms.ambientBg = `url("${cached}")`;
      flushMetricsStyle();
      return;
    }
    const gen = (window.__AGY_WP_BLUR_GEN__ = (window.__AGY_WP_BLUR_GEN__ || 0) + 1);
    const runBake = () => {
      if (window.__AGY_WP_BLUR_GEN__ !== gen) return;
      const img = new Image();
      if (!/^(?:data|blob|file):/i.test(srcUrl)) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => {
        if (window.__AGY_WP_BLUR_GEN__ !== gen) return;
        try {
          const w = 384;
          const h = Math.max(120, Math.round((img.naturalHeight || 1080) * (w / (img.naturalWidth || 1920))));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) return;
          const pad = Math.ceil(AMBIENT_BLUR_PX * 2);
          const srcCanvas = document.createElement('canvas');
          srcCanvas.width = w + pad * 2;
          srcCanvas.height = h + pad * 2;
          const sctx = srcCanvas.getContext('2d');
          if (sctx) {
            sctx.drawImage(img, 0, 0, srcCanvas.width, srcCanvas.height);
            sctx.drawImage(img, pad, pad, w, h);
            ctx.filter = `blur(${AMBIENT_BLUR_PX}px)`;
            ctx.drawImage(srcCanvas, -pad, -pad);
            ctx.filter = 'none';
          } else {
            ctx.filter = `blur(${AMBIENT_BLUR_PX}px)`;
            ctx.drawImage(img, 0, 0, w, h);
            ctx.filter = 'none';
          }
          srcCanvas.width = 0;
          srcCanvas.height = 0;
          if (tintBg) {
            ctx.fillStyle = tintBg;
            ctx.fillRect(0, 0, w, h);
          }
          if (darknessAlpha > 0) {
            ctx.fillStyle = `rgba(0, 0, 0, ${darknessAlpha})`;
            ctx.fillRect(0, 0, w, h);
          }
          const applyBakedUrl = (bakedUrl) => {
            canvas.width = 0;
            canvas.height = 0;
            if (window.__AGY_WP_BLUR_GEN__ !== gen) {
              if (typeof bakedUrl === 'string' && bakedUrl.startsWith('blob:')) {
                try { URL.revokeObjectURL(bakedUrl); } catch (e) {}
              }
              return;
            }
            putBlurCache(key, bakedUrl);
            const curMs = window.__AGY_WP_METRICS_STATE__ || (window.__AGY_WP_METRICS_STATE__ = { ambientBg: '', holeClip: '' });
            curMs.ambientBg = `url("${bakedUrl}")`;
            flushMetricsStyle();
          };
          if (typeof canvas.toBlob === 'function' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
            canvas.toBlob((blob) => {
              if (blob) applyBakedUrl(URL.createObjectURL(blob));
              else applyBakedUrl(toShortBlobUrl(canvas.toDataURL('image/webp', 0.86)));
            }, 'image/webp', 0.86);
          } else {
            applyBakedUrl(toShortBlobUrl(canvas.toDataURL('image/webp', 0.86)));
          }
        } catch (e) {}
      };
      img.src = srcUrl;
    };
    if (deferMs > 0) {
      window.__AGY_WP_BLUR_TIMER__ = setTimeout(() => {
        window.__AGY_WP_BLUR_TIMER__ = 0;
        runBake();
      }, deferMs);
    } else {
      runBake();
    }
  }

  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0;
    const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
      else if (max === g) h = ((b - r) / d + 2) / 6;
      else h = ((r - g) / d + 4) / 6;
    }
    return [h * 360, s, l];
  }

  function hslToRgb(h, s, l) {
    h = ((h % 360) + 360) % 360 / 360;
    if (s === 0) {
      const v = Math.round(l * 255);
      return [v, v, v];
    }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const hue2rgb = (t) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    return [
      Math.round(hue2rgb(h + 1 / 3) * 255),
      Math.round(hue2rgb(h) * 255),
      Math.round(hue2rgb(h - 1 / 3) * 255)
    ];
  }

  function rgbToHex(r, g, b) {
    return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  }

  function relLum(r, g, b) {
    const f = (v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  }

  function contrastRatio(a, b) {
    const l1 = relLum(a[0], a[1], a[2]);
    const l2 = relLum(b[0], b[1], b[2]);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  function ensureWcagAccent(h, s, startL, bgRgb, isLight) {
    let l = startL;
    let rgb = hslToRgb(h, s, l);
    for (let k = 0; k < 10 && contrastRatio(rgb, bgRgb) < 4.5; k++) {
      l = isLight ? Math.max(0.24, l - 0.05) : Math.min(0.88, l + 0.04);
      rgb = hslToRgb(h, s, l);
    }
    return rgb;
  }

  function clampF(v, lo, hi) {
    return Number(Math.max(lo, Math.min(hi, v)).toFixed(2));
  }

  function buildAutoThemeFromPalette(p) {
    const [pr, pg, pb] = p.primary;
    const [sr, sg, sb] = p.secondary;
    const [br, bg, bb] = p.base;
    const isLight = Boolean(p.isLight);
    const z = p.zones || { top: { y: 0.2, std: 0.1 }, left: { y: 0.2, std: 0.1 }, center: { y: 0.2, std: 0.1 }, avgY: 0.2 };
    const pHex = rgbToHex(pr, pg, pb);
    const sHex = rgbToHex(sr, sg, sb);
    const oRgb = `${br}, ${bg}, ${bb}`;
    const hA = isLight
      ? clampF(0.44 + (1 - z.top.y) * 0.38 + z.top.std * 0.32, 0.44, 0.82)
      : clampF(0.24 + z.top.y * 0.44 + z.top.std * 0.35, 0.24, 0.66);
    const sA = isLight
      ? clampF(0.48 + (1 - z.left.y) * 0.38 + z.left.std * 0.32, 0.48, 0.84)
      : clampF(0.26 + z.left.y * 0.44 + z.left.std * 0.35, 0.26, 0.68);
    const cA = isLight
      ? clampF(0.56 + (1 - z.center.y) * 0.18 + z.center.std * 0.16, 0.56, 0.74)
      : clampF(0.58 + z.center.y * 0.32 + z.center.std * 0.28, 0.58, 0.86);
    const iA = isLight
      ? clampF(0.60 + (1 - z.center.y) * 0.28 + z.center.std * 0.22, 0.60, 0.86)
      : clampF(0.46 + z.center.y * 0.32 + z.center.std * 0.25, 0.46, 0.78);
    const bA = isLight
      ? clampF(0.12 + z.center.std * 0.35, 0.12, 0.26)
      : clampF(0.18 + z.center.std * 0.45, 0.18, 0.36);
    const mRgb = isLight ? '15, 23, 42' : oRgb;
    return {
      concept: 'Auto-synced from wallpaper',
      isLight,
      primary: pHex,
      secondary: sHex,
      glow: `rgba(${pr}, ${pg}, ${pb}, ${isLight ? 0.20 : 0.28})`,
      bg: isLight
        ? `linear-gradient(145deg, rgba(255, 255, 255, 0.92) 0%, rgba(${oRgb}, 0.96) 100%)`
        : `linear-gradient(145deg, rgba(${Math.min(255, br + 12)}, ${Math.min(255, bg + 10)}, ${Math.min(255, bb + 14)}, 0.88) 0%, rgba(${oRgb}, 0.94) 100%)`,
      frameBg: `linear-gradient(135deg, rgba(${pr}, ${pg}, ${pb}, ${isLight ? 0.58 : 0.74}) 0%, rgba(${sr}, ${sg}, ${sb}, ${isLight ? 0.44 : 0.52}) 55%, rgba(${pr}, ${pg}, ${pb}, ${isLight ? 0.52 : 0.66}) 100%)`,
      textColor: isLight ? '#0f172a' : '#f8fafc',
      uiTextColor: isLight ? '#0f172a' : 'rgba(248, 250, 252, 0.96)',
      uiMutedColor: isLight ? '#334155' : 'rgba(241, 245, 249, 0.88)',
      borderColor: `rgba(${pr}, ${pg}, ${pb}, ${isLight ? 0.30 : 0.38})`,
      innerBorder: isLight ? '1px solid rgba(15, 23, 42, 0.10)' : `1px solid rgba(${pr}, ${pg}, ${pb}, 0.20)`,
      overlayRgb: oRgb,
      pureBg: isLight
        ? `radial-gradient(circle at 75% 22%, rgba(${pr}, ${pg}, ${pb}, 0.20) 0%, transparent 54%), radial-gradient(circle at 18% 82%, rgba(${sr}, ${sg}, ${sb}, 0.14) 0%, transparent 50%), linear-gradient(160deg, #f8fafc 0%, rgb(${oRgb}) 100%)`
        : `radial-gradient(circle at 75% 25%, rgba(${pr}, ${pg}, ${pb}, 0.24) 0%, transparent 55%), radial-gradient(circle at 20% 80%, rgba(${sr}, ${sg}, ${sb}, 0.16) 0%, transparent 50%), linear-gradient(160deg, rgb(${oRgb}) 0%, #070910 100%)`,
      sidebarBg: `rgba(${oRgb}, ${sA})`,
      sidebarHoverBg: `rgba(${pr}, ${pg}, ${pb}, ${isLight ? 0.12 : 0.16})`,
      sidebarActiveBg: `rgba(${pr}, ${pg}, ${pb}, ${isLight ? 0.18 : 0.24})`,
      sidebarEnhanceText: true,
      aiCardBg: `rgba(${oRgb}, ${cA})`,
      aiCardBorder: isLight ? `rgba(15, 23, 42, ${bA})` : `rgba(${pr}, ${pg}, ${pb}, ${bA})`,
      headerBg: `rgba(${oRgb}, ${hA})`,
      headerBorder: isLight ? 'rgba(15, 23, 42, 0.10)' : `rgba(${pr}, ${pg}, ${pb}, 0.16)`,
      btnBg: isLight
        ? 'rgba(255, 255, 255, 0.78)'
        : `rgba(${Math.min(255, br + 18)}, ${Math.min(255, bg + 16)}, ${Math.min(255, bb + 22)}, 0.62)`,
      inputGlassBg: `rgba(${oRgb}, ${iA})`,
      modalBg: `rgba(${mRgb}, 0.96)`,
      modalHeaderBg: isLight
        ? 'rgba(22, 32, 54, 0.92)'
        : `rgba(${Math.min(255, br + 8)}, ${Math.min(255, bg + 8)}, ${Math.min(255, bb + 12)}, 0.92)`,
      cardBg: isLight
        ? 'rgba(20, 30, 50, 0.84)'
        : `rgba(${Math.min(255, br + 6)}, ${Math.min(255, bg + 6)}, ${Math.min(255, bb + 10)}, 0.82)`,
      zoneMetrics: { avgY: +z.avgY.toFixed(2), hA, sA, cA, iA, isLight }
    };
  }

  function extractPaletteFromImage(imgUrl, cacheKey, onDone) {
    if (!imgUrl || !cacheKey) return;
    const cache = window.__AGY_WP_PALETTE_CACHE__ instanceof Map
      ? window.__AGY_WP_PALETTE_CACHE__
      : (window.__AGY_WP_PALETTE_CACHE__ = new Map());
    if (cache.has(cacheKey)) {
      if (onDone) onDone(cache.get(cacheKey));
      return;
    }
    if (window.__AGY_WP_PALETTE_PENDING__ === cacheKey) return;
    window.__AGY_WP_PALETTE_PENDING__ = cacheKey;
    const img = new Image();
    if (!/^(?:data|blob|file):/i.test(imgUrl)) img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = 48, h = 27;
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h).data;
        c.width = 0; c.height = 0;

        // 18 hue buckets + 3-zone luminance/variance analysis (top header, left sidebar, center chat)
        const buckets = Array.from({ length: 18 }, () => ({ w: 0, hSin: 0, hCos: 0, s: 0, l: 0 }));
        const zTop = [0, 0, 0], zLeft = [0, 0, 0], zMid = [0, 0, 0];
        let rSum = 0, gSum = 0, bSum = 0, ySum = 0, pxCount = 0;
        for (let py = 0; py < h; py++) {
          for (let px = 0; px < w; px++) {
            const i = (py * w + px) * 4;
            const r = data[i], g = data[i + 1], b = data[i + 2];
            rSum += r; gSum += g; bSum += b; pxCount++;
            const yN = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
            ySum += yN;
            if (py < 4) { zTop[0] += yN; zTop[1] += yN * yN; zTop[2]++; }
            if (px < 11) { zLeft[0] += yN; zLeft[1] += yN * yN; zLeft[2]++; }
            if (py >= 4 && px >= 11) { zMid[0] += yN; zMid[1] += yN * yN; zMid[2]++; }
            const [hue, sat, lum] = rgbToHsl(r, g, b);
            if (sat < 0.14 || lum < 0.08 || lum > 0.92) continue;
            const idx = Math.floor(hue / 20) % 18;
            const weight = (sat * sat) * (1 - Math.abs(lum - 0.52) * 1.1);
            if (weight <= 0) continue;
            const rad = (hue * Math.PI) / 180;
            const bk = buckets[idx];
            bk.w += weight;
            bk.hSin += Math.sin(rad) * weight;
            bk.hCos += Math.cos(rad) * weight;
            bk.s += sat * weight;
            bk.l += lum * weight;
          }
        }

        const zStat = (z) => {
          const y = z[2] ? z[0] / z[2] : 0.2;
          return { y, std: z[2] ? Math.sqrt(Math.max(0, z[1] / z[2] - y * y)) : 0 };
        };
        const avgY = pxCount ? ySum / pxCount : 0.2;
        const zones = { top: zStat(zTop), left: zStat(zLeft), center: zStat(zMid), avgY };
        const isLight = avgY > 0.66;

        const ranked = buckets
          .map((bk, idx) => ({ idx, ...bk }))
          .filter((bk) => bk.w > 0)
          .sort((a, b) => b.w - a.w);

        const avgR = pxCount ? rSum / pxCount : 16;
        const avgG = pxCount ? gSum / pxCount : 18;
        const avgB = pxCount ? bSum / pxCount : 28;
        const [avgH, avgS] = rgbToHsl(avgR, avgG, avgB);

        let pH = avgH, pS = Math.max(0.45, Math.min(0.82, avgS * 1.4));
        if (ranked.length > 0) {
          const top = ranked[0];
          pH = (Math.atan2(top.hSin, top.hCos) * 180) / Math.PI;
          if (pH < 0) pH += 360;
          pS = Math.max(0.50, Math.min(0.88, top.s / top.w));
        }

        let sH = (pH + 38) % 360, sS = Math.max(0.42, pS * 0.9);
        const second = ranked.find((bk) => {
          const h2 = ((Math.atan2(bk.hSin, bk.hCos) * 180) / Math.PI + 360) % 360;
          const diff = Math.min(Math.abs(h2 - pH), 360 - Math.abs(h2 - pH));
          return diff >= 32;
        });
        if (second) {
          sH = ((Math.atan2(second.hSin, second.hCos) * 180) / Math.PI + 360) % 360;
          sS = Math.max(0.45, Math.min(0.85, second.s / second.w));
        }

        const base = isLight
          ? hslToRgb(pH, Math.min(0.18, pS * 0.25), 0.96)
          : hslToRgb(pH, Math.min(0.36, pS * 0.45), 0.085);
        const primary = ensureWcagAccent(pH, pS, isLight ? 0.42 : 0.68, base, isLight);
        const secondary = ensureWcagAccent(sH, sS, isLight ? 0.40 : 0.64, base, isLight);
        const themeObj = buildAutoThemeFromPalette({ primary, secondary, base, isLight, zones });

        while (cache.size >= 12) cache.delete(cache.keys().next().value);
        cache.set(cacheKey, themeObj);
        if (window.__AGY_WP_PALETTE_PENDING__ === cacheKey) window.__AGY_WP_PALETTE_PENDING__ = '';
        if (onDone) onDone(themeObj);
      } catch (e) {
        if (window.__AGY_WP_PALETTE_PENDING__ === cacheKey) window.__AGY_WP_PALETTE_PENDING__ = '';
      }
    };
    img.onerror = () => {
      if (window.__AGY_WP_PALETTE_PENDING__ === cacheKey) window.__AGY_WP_PALETTE_PENDING__ = '';
    };
    img.src = imgUrl;
  }

  function getEffectiveTheme(stOverride) {
    const st = stOverride || getState();
    const baseTheme = THEMES[st.themeName] || THEMES[DEFAULT_THEME_KEY];
    if (!st.autoColor || !st.wpEnabled) return baseTheme;
    const isVid = st.wpMode === 'video' && Boolean(st.customVideo);
    const cacheKey = isVid ? st.customVideo : st.customWp;
    if (!cacheKey) return baseTheme;
    const cache = window.__AGY_WP_PALETTE_CACHE__;
    return (cache instanceof Map && cache.get(cacheKey)) || baseTheme;
  }

  function captureVideoFrame(videoEl, wpVideoUrl) {
    if (!videoEl || videoEl.readyState < 2 || !wpVideoUrl) return '';
    try {
      const w = 480;
      const h = Math.max(150, Math.round(w * ((videoEl.videoHeight || 1080) / Math.max(1, videoEl.videoWidth || 1920))));
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const gctx = c.getContext('2d');
      if (!gctx) {
        c.width = 0;
        c.height = 0;
        return '';
      }
      gctx.drawImage(videoEl, 0, 0, w, h);
      const frameUrl = c.toDataURL('image/webp', 0.85);
      c.width = 0;
      c.height = 0;
      window.__AGY_WP_VIDEO_FRAME__ = frameUrl;
      window.__AGY_WP_VIDEO_FRAME_SRC__ = wpVideoUrl;
      return frameUrl;
    } catch (e) {
      return '';
    }
  }

  function shouldPlayVideo() {
    return !document.hidden && !window.__AGY_WP_OCCLUDED__;
  }

  function syncVideoPlaybackState(vidOverride) {
    const vid = vidOverride || document.getElementById('agy-wp-video');
    if (!vid || !vid.getAttribute('data-src')) return;
    const cur = getState();
    if (!cur.modEnabled || cur.wpMode !== 'video') return;
    if (shouldPlayVideo()) {
      delete vid.dataset.agyWpPausedByIdle;
      if (vid.paused) vid.play().catch(() => {});
    } else {
      vid.dataset.agyWpPausedByIdle = '1';
      if (!vid.paused) vid.pause();
    }
  }

  function releaseVideoDecoder(videoEl) {
    if (!videoEl) return;
    videoEl.pause();
    videoEl.style.opacity = '0';
    videoEl.style.display = 'none';
    if (videoEl.getAttribute('src') || videoEl.getAttribute('data-src')) {
      videoEl.removeAttribute('src');
      videoEl.removeAttribute('data-src');
      videoEl.removeAttribute('poster');
      videoEl.load();
    }
  }

  function syncMediaLayer(st, mainTheme, wpImageUrl, wpVideoUrl, isVideoMode, overlayRgb, darknessAlpha, chatBlurPct, deferMs = 0) {
    const chatBody = findChatBody();
    let layer = document.getElementById('agy-wp-bg');
    if (layer && (layer.tagName !== 'AGY-WP-BG' || (chatBody && layer.parentElement !== chatBody))) {
      releaseVideoDecoder(document.getElementById('agy-wp-video'));
      layer.remove();
      layer = null;
    }

    const hasMedia = Boolean(st.modEnabled && ((isVideoMode && wpVideoUrl) || (!isVideoMode && wpImageUrl)));
    if (!st.modEnabled || !chatBody || !hasMedia) {
      releaseVideoDecoder(document.getElementById('agy-wp-video'));
      if (layer) layer.remove();
      if (!st.modEnabled || !hasMedia) syncAmbientBlur(null);
      return;
    }

    if (!layer) {
      layer = document.createElement('agy-wp-bg');
      layer.id = 'agy-wp-bg';
      layer.style.cssText = 'display:block;position:absolute;inset:0;width:100%;height:100%;z-index:0;pointer-events:none;overflow:hidden;contain:strict;background:transparent;';
      layer.innerHTML = `
        <video id="agy-wp-video" muted loop playsinline preload="auto" disablepictureinpicture disableremoteplayback style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:center center;display:none;opacity:0;transition:opacity 0.28s ease;"></video>
        <img id="agy-wp-img" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:center center;display:none;opacity:0;transition:opacity 0.25s ease;" />
        <div id="agy-wp-scrim" style="position:absolute;inset:0;pointer-events:none;z-index:2;transition:background-color 0.2s ease, opacity 0.25s ease;"></div>
      `;
      chatBody.insertBefore(layer, chatBody.firstChild);
    }

    layer.classList.remove('agy-wp-hidden');
    layer.style.contain = 'strict';
    const videoEl = document.getElementById('agy-wp-video');
    const imgEl = document.getElementById('agy-wp-img');
    const scrimEl = document.getElementById('agy-wp-scrim');
    const blurRatio = Math.max(0, Math.min(1, chatBlurPct / 100));
    const blurPx = Number((blurRatio * 16).toFixed(2));
    const blurScale = blurRatio > 0 ? Number((1 + blurRatio * 0.06).toFixed(4)) : 1;
    const frostAlpha = Number((blurRatio * (mainTheme.isLight ? 0.44 : 0.34)).toFixed(3));
    if (scrimEl) {
      const bg = darknessAlpha > 0 && frostAlpha > 0
        ? `linear-gradient(rgba(0,0,0,${darknessAlpha}),rgba(0,0,0,${darknessAlpha})),rgba(${overlayRgb},${frostAlpha})`
        : darknessAlpha > 0
        ? `rgba(0,0,0,${darknessAlpha})`
        : frostAlpha > 0
        ? `rgba(${overlayRgb},${frostAlpha})`
        : 'transparent';
      scrimEl.style.background = bg;
      scrimEl.style.opacity = bg === 'transparent' ? '0' : '1';
    }

    if (isVideoMode && wpVideoUrl) {
      if (imgEl) {
        imgEl.style.display = 'none';
        imgEl.style.opacity = '0';
      }
      if (!videoEl) return;
      videoEl.removeAttribute('autoplay');
      videoEl.disablePictureInPicture = true;
      videoEl.disableRemotePlayback = true;
      videoEl.style.transform = blurScale > 1 ? `scale(${blurScale})` : 'none';
      videoEl.style.filter = blurPx > 0 ? `blur(${blurPx}px)` : 'none';
      videoEl.style.display = 'block';
      if (!/^(?:data|blob|file):/i.test(wpVideoUrl)) {
        videoEl.crossOrigin = 'anonymous';
      } else {
        videoEl.removeAttribute('crossorigin');
      }

      const markReady = () => {
        videoEl.style.opacity = '1';
      };
      if (videoEl.readyState >= 2) markReady();

      const bakeVideoAmbient = (delay = 0) => {
        const curSt = getState();
        if (!curSt.modEnabled || curSt.wpMode !== 'video') return;
        const curTheme = getEffectiveTheme(curSt);
        const curDark = Number(((100 - curSt.brightness) / 100).toFixed(3));
        const frame = (window.__AGY_WP_VIDEO_FRAME_SRC__ === wpVideoUrl && window.__AGY_WP_VIDEO_FRAME__)
          ? window.__AGY_WP_VIDEO_FRAME__
          : captureVideoFrame(videoEl, wpVideoUrl);
        if (frame) {
          syncAmbientBlur(frame, curDark, curTheme.sidebarBg || curTheme.headerBg || '', delay);
          if (curSt.autoColor && curSt.customVideo) {
            const cache = window.__AGY_WP_PALETTE_CACHE__;
            if (!(cache instanceof Map) || !cache.has(curSt.customVideo)) {
              extractPaletteFromImage(frame, curSt.customVideo, () => {
                if (getState().autoColor && getState().modEnabled) applyConfig({}, { skipSave: true });
              });
            }
          }
        }
      };

      if (videoEl.getAttribute('data-src') !== wpVideoUrl) {
        window.__AGY_WP_VIDEO_FRAME__ = '';
        window.__AGY_WP_VIDEO_FRAME_SRC__ = '';
        videoEl.style.opacity = '0';
        videoEl.setAttribute('data-src', wpVideoUrl);
        videoEl.onloadeddata = () => {
          markReady();
          bakeVideoAmbient(0);
        };
        videoEl.onplaying = markReady;
        videoEl.onerror = () => { videoEl.style.opacity = '0'; };
        videoEl.src = wpVideoUrl;
        videoEl.load();
        syncVideoPlaybackState(videoEl);
      } else {
        if (videoEl.readyState >= 2) bakeVideoAmbient(deferMs);
        syncVideoPlaybackState(videoEl);
      }
      return;
    }

    releaseVideoDecoder(videoEl);
    if (imgEl && wpImageUrl) {
      imgEl.style.transform = blurScale > 1 ? `scale(${blurScale})` : 'none';
      imgEl.style.filter = blurPx > 0 ? `blur(${blurPx}px)` : 'none';
      imgEl.style.display = 'block';
      if (!/^(?:data|blob|file):/i.test(wpImageUrl)) {
        imgEl.crossOrigin = 'anonymous';
      } else {
        imgEl.removeAttribute('crossorigin');
      }
      if (imgEl.getAttribute('data-src') !== wpImageUrl) {
        imgEl.style.opacity = '0';
        imgEl.setAttribute('data-src', wpImageUrl);
        imgEl.onload = () => { imgEl.style.opacity = '1'; };
        imgEl.src = wpImageUrl;
        if (imgEl.complete) imgEl.style.opacity = '1';
      } else {
        imgEl.style.opacity = '1';
      }
      syncAmbientBlur(wpImageUrl, darknessAlpha, mainTheme.sidebarBg || mainTheme.headerBg || '', deferMs);
    }
  }

  function applyConfig(overrides = {}, opts = {}) {
    const prev = getState();
    const hasOverrides = overrides && Object.keys(overrides).length > 0;
    const st = hasOverrides ? { ...prev, ...overrides } : { ...prev };
    st.brightness = clampInt(st.brightness, 0, 100, 75);
    st.chatBlur = clampInt(st.chatBlur, 0, 100, 0);
    if (overrides.modEnabled !== undefined) st.modEnabled = Boolean(overrides.modEnabled);
    else if (overrides.wpEnabled !== undefined) st.modEnabled = Boolean(overrides.wpEnabled);
    st.wpEnabled = st.modEnabled;
    if (!THEMES[st.themeName]) st.themeName = DEFAULT_THEME_KEY;
    if (!THEMES[st.bubbleName]) st.bubbleName = st.themeName;
    if (!INPUT_STYLES[st.inputStyle]) st.inputStyle = 'glass';

    if (hasOverrides || !window.__AGY_WP_STORAGE_SYNCED__) {
      window.__AGY_WP_STORAGE_SYNCED__ = true;
      try {
        if (!hasOverrides || st.themeName !== prev.themeName) localStorage.setItem(STORAGE_THEME, st.themeName);
        if (!hasOverrides || st.bubbleName !== prev.bubbleName) localStorage.setItem(STORAGE_BUBBLE, st.bubbleName);
        if (!hasOverrides || st.inputStyle !== prev.inputStyle) localStorage.setItem(STORAGE_INPUT, st.inputStyle);
        if (!hasOverrides || st.brightness !== prev.brightness) localStorage.setItem(STORAGE_BRIGHTNESS, String(st.brightness));
        if (!hasOverrides || st.chatBlur !== prev.chatBlur) localStorage.setItem(STORAGE_CHAT_BLUR, String(st.chatBlur));
        if (!hasOverrides || st.modEnabled !== prev.modEnabled) localStorage.setItem(STORAGE_MOD_ENABLED, String(st.modEnabled));
        if (!hasOverrides || st.wpMode !== prev.wpMode) localStorage.setItem(STORAGE_WP_MODE, st.wpMode);
        if (overrides.customWp !== undefined) localStorage.setItem(STORAGE_CUSTOM_WP, overrides.customWp);
        if (overrides.customVideo !== undefined) localStorage.setItem(STORAGE_CUSTOM_VIDEO, overrides.customVideo);
        if (overrides.savedImages !== undefined) localStorage.setItem(STORAGE_SAVED_IMAGES, JSON.stringify(st.savedImages));
        if (overrides.savedVideos !== undefined) localStorage.setItem(STORAGE_SAVED_VIDEOS, JSON.stringify(st.savedVideos));
        if (overrides.lang === 'vi' || overrides.lang === 'en') localStorage.setItem(STORAGE_LANG, overrides.lang);
        if (overrides.autoColor !== undefined) localStorage.setItem(STORAGE_AUTO_COLOR, String(Boolean(st.autoColor)));
      } catch (e) {}
    }
    window.__AGY_WP_STATE_CACHE__ = st;

    if (!opts.skipSave) {
      persistConfig(st, Boolean(opts.debounceSave));
    }

    const baseTheme = THEMES[st.themeName] || THEMES[DEFAULT_THEME_KEY];
    const wpUrl = toShortBlobUrl(resolveMediaUrl(st.customWp || baseTheme.wallpaper || ''));
    const wpVideoUrl = resolveMediaUrl(st.customVideo || baseTheme.wallpaperVideo || '');
    const isVideoMode = Boolean(st.modEnabled && st.wpMode === 'video' && wpVideoUrl);

    if (st.autoColor && st.modEnabled && !isVideoMode && st.customWp && wpUrl) {
      const pCache = window.__AGY_WP_PALETTE_CACHE__;
      if (!(pCache instanceof Map) || !pCache.has(st.customWp)) {
        extractPaletteFromImage(wpUrl, st.customWp, () => {
          if (getState().autoColor && getState().modEnabled) applyConfig({}, { skipSave: true });
        });
      }
    }

    const mainTheme = getEffectiveTheme(st);
    const bubbleTheme = st.autoColor ? mainTheme : (THEMES[st.bubbleName] || mainTheme);

    let styleEl = document.getElementById('agy-wp-style');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'agy-wp-style';
      (document.head || document.documentElement).appendChild(styleEl);
    }

    const modalBg = mainTheme.modalBg || 'rgba(11, 15, 25, 0.96)';
    const sidebarHoverBg = mainTheme.sidebarHoverBg || 'rgba(255, 255, 255, 0.08)';

    const sharedStudioAndBtnCss = `
      #agy-wp-modal-dialog {
        background: ${modalBg} !important;
        border-color: ${mainTheme.borderColor} !important;
        box-shadow: 0 24px 64px rgba(0, 0, 0, 0.88), 0 0 28px ${mainTheme.glow} !important;
      }
      #agy-wp-modal-header {
        background: ${mainTheme.modalHeaderBg || 'rgba(17, 23, 38, 0.90)'} !important;
      }
      #agy-wp-sidebar-btn {
        transition: background-color 0.16s ease, color 0.16s ease, transform 0.16s ease !important;
      }
      #agy-wp-sidebar-btn:hover {
        background: ${sidebarHoverBg} !important;
      }
      #agy-wp-sidebar-btn:active {
        transform: scale(0.98);
      }
      #agy-wp-sidebar-btn svg {
        color: ${st.modEnabled ? mainTheme.primary : 'currentColor'} !important;
        opacity: ${st.modEnabled ? '1' : '0.55'};
        transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.16s ease;
      }
      #agy-wp-sidebar-btn:hover svg {
        transform: scale(1.1);
      }
      @keyframes agyWpBackdropIn {
        from { opacity: 0; }
        to { opacity: 1; }
      }
      @keyframes agyWpDialogIn {
        from { opacity: 0; transform: translateY(14px) scale(0.97); }
        to { opacity: 1; transform: translateY(0) scale(1); }
      }
      #agy-wp-modal-backdrop {
        opacity: 0;
        transition: opacity 0.18s ease;
      }
      #agy-wp-modal-backdrop.agy-wp-open {
        opacity: 1;
        animation: agyWpBackdropIn 0.18s ease-out both;
      }
      #agy-wp-modal-backdrop.agy-wp-closing {
        opacity: 0;
        pointer-events: none;
      }
      #agy-wp-modal-backdrop #agy-wp-modal-dialog {
        transform: translateY(12px) scale(0.97);
        opacity: 0;
        transition: transform 0.22s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.18s ease, border-color 0.2s ease, box-shadow 0.2s ease;
      }
      #agy-wp-modal-backdrop.agy-wp-open #agy-wp-modal-dialog {
        transform: translateY(0) scale(1);
        opacity: 1;
        animation: agyWpDialogIn 0.22s cubic-bezier(0.16, 1, 0.3, 1) both;
      }
      #agy-wp-modal-backdrop.agy-wp-closing #agy-wp-modal-dialog {
        transform: translateY(8px) scale(0.98);
        opacity: 0;
      }
      .agy-wp-card-anim {
        transition: transform 0.18s cubic-bezier(0.16, 1, 0.3, 1), border-color 0.18s ease, box-shadow 0.18s ease, background-color 0.18s ease !important;
      }
      .agy-wp-card-anim:hover {
        transform: translateY(-2px);
        border-color: ${mainTheme.primary} !important;
        box-shadow: 0 8px 22px rgba(0, 0, 0, 0.36), 0 0 14px ${mainTheme.glow};
      }
      .agy-wp-card-anim:active {
        transform: translateY(0) scale(0.985);
      }
      .agy-wp-btn-anim {
        transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, transform 0.14s ease !important;
      }
      .agy-wp-btn-anim:hover {
        background: rgba(255, 255, 255, 0.14) !important;
      }
      .agy-wp-btn-anim:active {
        transform: scale(0.96);
      }
      @media (prefers-reduced-motion: reduce) {
        #agy-wp-modal-backdrop,
        #agy-wp-modal-backdrop #agy-wp-modal-dialog,
        .agy-wp-card-anim,
        .agy-wp-btn-anim,
        #agy-wp-sidebar-btn {
          animation: none !important;
          transition: none !important;
        }
      }
    `;

    // When mod is toggled OFF, restore native Antigravity UI while keeping sidebar button & Studio modal usable
    if (!st.modEnabled) {
      syncAmbientBlur(null);
      releaseVideoDecoder(document.getElementById('agy-wp-video'));
      const oldBg = document.getElementById('agy-wp-bg');
      if (oldBg) oldBg.remove();
      document.querySelectorAll('[data-agy-wp-resp]').forEach((el) => delete el.dataset.agyWpResp);
      document.querySelectorAll('[data-agy-wp-status-card]').forEach((el) => delete el.dataset.agyWpStatusCard);
      const ms = window.__AGY_WP_METRICS_STATE__ || (window.__AGY_WP_METRICS_STATE__ = { ambientBg: '', holeClip: '' });
      ms.ambientBg = '';
      ms.holeClip = '';
      flushMetricsStyle();
      const offCss = compactCss(sharedStudioAndBtnCss);
      if (window.__AGY_WP_LAST_STYLE_CSS__ !== offCss) {
        window.__AGY_WP_LAST_STYLE_CSS__ = offCss;
        styleEl.textContent = offCss;
      }
      window.__AGY_WP_LAST_TBO_KEY__ = '';
      syncTitleBarOverlay(st);
      clearTitleBarTimers();
      return;
    }

    const darknessAlpha = Number(((100 - st.brightness) / 100).toFixed(3));
    const chatFrostAlpha = Number(((st.chatBlur / 100) * (mainTheme.isLight ? 0.44 : 0.34)).toFixed(3));
    const overlayRgb = mainTheme.overlayRgb || '8, 10, 18';
    const isLight = Boolean(mainTheme.isLight);
    const hasCustomMedia = Boolean((isVideoMode && wpVideoUrl) || (!isVideoMode && wpUrl));
    const fallbackPureBg = mainTheme.pureBg || `radial-gradient(circle at 75% 30%, ${mainTheme.glow} 0%, transparent 60%), linear-gradient(160deg, rgba(${overlayRgb}, 0.96) 0%, #070910 100%)`;
    const shellPureBg = (!hasCustomMedia && darknessAlpha > 0)
      ? `linear-gradient(rgba(0, 0, 0, ${darknessAlpha}), rgba(0, 0, 0, ${darknessAlpha})), ${fallbackPureBg}`
      : fallbackPureBg;

    const ptGuard = ':not([data-agy-management-page]):not([data-agy-powertools-root])';

    const chatBodyCss = `
      .agy-shell [data-main-content-body="true"]${ptGuard} {
        position: relative !important;
        overflow: hidden !important;
        margin: 0 !important;
        border-radius: 0 !important;
        background: ${hasCustomMedia ? 'transparent' : (chatFrostAlpha > 0 ? `rgba(${overlayRgb}, ${chatFrostAlpha})` : 'transparent')} !important;
        background-image: none !important;
        backdrop-filter: none !important;
        transition: background-color 0.2s ease !important;
      }
      .agy-shell [data-main-content-body="true"]${ptGuard} > :not(#agy-wp-bg) {
        position: relative;
        z-index: 1;
      }
      #agy-wp-bg {
        display: block !important;
        position: absolute !important;
        inset: 0 !important;
        width: 100% !important;
        height: 100% !important;
        z-index: 0 !important;
        pointer-events: none !important;
        overflow: hidden !important;
        contain: strict !important;
        margin: 0 !important;
        padding: 0 !important;
      }
      #agy-wp-bg.agy-wp-hidden {
        display: none !important;
      }
    `;

    const trans = 'background:transparent!important;background-color:transparent!important;background-image:none!important;';
    const hSel = 'body[data-has-browser-hole="true"] .agy-shell[data-agy-wp-hole-active="1"]';
    const wpCss = `
      .agy-shell {
        position: relative !important;
        isolation: isolate !important;
        background-image: ${shellPureBg} !important;
        background-size: cover !important;
        background-position: center center !important;
        background-repeat: no-repeat !important;
        image-rendering: auto !important;
      }
      .agy-sheet${ptGuard},
      .agy-inset-shell${ptGuard},
      .browser-hole-opaque${ptGuard},
      [data-side-panel-body="true"]${ptGuard},
      [class*="agy-inset-shell"]${ptGuard},
      [class*="--shell-canvas"]${ptGuard},
      .agy-shell div.absolute.bottom-0.pointer-events-none,
      .agy-shell [class*="z-50"] .pointer-events-none.right-full,
      .agy-shell .bg-background${ptGuard}:not([data-selected="true"]):not([data-testid="new-conversation-button"]):not(.settings-modal-container):not(.settings-modal-container *):not(#agy-wp-modal-backdrop *):not([data-agy-management-page] *):not([data-agy-powertools-root] *) {
        ${trans}
      }
      ${chatBodyCss}
      ${hSel}::before {
        content: "";
        position: absolute;
        inset: 0;
        z-index: -1;
        pointer-events: none;
        background-image: var(--agy-wp-ambient-bg, ${fallbackPureBg});
        background-size: cover;
        background-position: center center;
        background-repeat: no-repeat;
        clip-path: var(--agy-wp-hole-clip, none);
        will-change: transform;
      }
      ${hSel} > :not([data-has-browser-hole="true"]):not([data-browser-hole]:not([data-browser-hole="false"])):not(.settings-modal-container),
      ${hSel} .browser-hole-opaque:not([data-has-browser-hole="true"]),
      ${hSel} [data-pane-id]:not([data-has-browser-hole="true"]),
      ${hSel} [data-tiling-pane]:not([data-has-browser-hole="true"]),
      ${hSel} [data-main-content-header]:not([data-has-browser-hole="true"]),
      ${hSel} [data-side-panel-strip]:not([data-has-browser-hole="true"]) {
        ${trans}
      }
      ${hSel} [data-main-content-body]:not([data-has-browser-hole="true"]),
      ${hSel} [data-side-panel-body]:not([data-has-browser-hole="true"]) {
        box-shadow: none !important;
      }
      ${hSel} [data-split-sash] {
        background: rgba(56, 189, 248, 0.14) !important;
        background-image: none !important;
      }
    `;

    const isLiquidGlass = st.inputStyle === 'liquid_glass';
    const isDefaultInput = st.inputStyle === 'default';
    const inputCardBg = isLiquidGlass
      ? (isLight
        ? 'linear-gradient(180deg, rgba(255, 255, 255, 0.68) 0%, rgba(248, 250, 255, 0.52) 52%, rgba(240, 246, 255, 0.58) 100%)'
        : 'linear-gradient(180deg, rgba(255, 255, 255, 0.20) 0%, rgba(255, 255, 255, 0.06) 42%, rgba(12, 16, 28, 0.24) 100%)')
      : isDefaultInput
      ? (isLight ? 'rgba(255, 255, 255, 0.90)' : 'rgba(18, 20, 26, 0.90)')
      : (bubbleTheme.inputGlassBg || 'rgba(14, 18, 30, 0.52)');

    const inputOuterBorder = isLiquidGlass
      ? (isLight
        ? 'linear-gradient(155deg, rgba(255, 255, 255, 0.92) 0%, rgba(148, 163, 184, 0.34) 45%, rgba(255, 255, 255, 0.78) 100%)'
        : 'linear-gradient(155deg, rgba(255, 255, 255, 0.60) 0%, rgba(255, 255, 255, 0.14) 38%, rgba(255, 255, 255, 0.08) 66%, rgba(255, 255, 255, 0.40) 100%)')
      : isDefaultInput
      ? (isLight ? 'rgba(15, 23, 42, 0.14)' : 'rgba(255, 255, 255, 0.12)')
      : bubbleTheme.frameBg;

    const inputOuterShadow = isLiquidGlass
      ? (isLight
        ? '0 10px 30px rgba(15, 23, 42, 0.12), inset 0 1px 0 rgba(255, 255, 255, 0.85)'
        : '0 12px 34px rgba(0, 0, 0, 0.34), 0 0 0 0.5px rgba(255, 255, 255, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.42)')
      : isDefaultInput
      ? '0 4px 16px rgba(0, 0, 0, 0.26)'
      : `0 6px 24px rgba(0, 0, 0, 0.42), 0 0 14px ${bubbleTheme.glow}`;

    const inputInnerShadow = isLiquidGlass
      ? (isLight
        ? 'inset 0 1.5px 1px rgba(255, 255, 255, 0.88), inset 0 -1px 1px rgba(15, 23, 42, 0.06)'
        : 'inset 0 1.5px 1px rgba(255, 255, 255, 0.40), inset 0 -1px 1px rgba(255, 255, 255, 0.12), inset 0 14px 24px -16px rgba(255, 255, 255, 0.26)')
      : 'none';

    const inputInnerBorder = isLiquidGlass
      ? (isLight ? '1px solid rgba(255, 255, 255, 0.55)' : '1px solid rgba(255, 255, 255, 0.16)')
      : isDefaultInput
      ? (isLight ? '1px solid rgba(15, 23, 42, 0.08)' : '1px solid rgba(255, 255, 255, 0.06)')
      : (bubbleTheme.innerBorder || '1px solid rgba(255, 255, 255, 0.07)');

    const sidebarBg = mainTheme.sidebarBg || 'rgba(10, 14, 24, 0.34)';
    const sidebarActiveBg = mainTheme.sidebarActiveBg || (isLight ? 'rgba(37, 99, 235, 0.16)' : 'rgba(167, 139, 250, 0.22)');
    const btnBg = mainTheme.btnBg || 'rgba(24, 32, 54, 0.60)';

    const uiInk = mainTheme.uiTextColor || (isLight ? '#0f172a' : 'rgba(248, 250, 252, 0.96)');
    const uiMutedInk = mainTheme.uiMutedColor || (isLight ? '#334155' : 'rgba(241, 245, 249, 0.88)');
    const uiShadow = isLight ? 'none' : '0 1px 4px rgba(0, 0, 0, 0.92), 0 0 8px rgba(0, 0, 0, 0.68)';
    const pillBg = mainTheme.pillBg || (isLight ? 'rgba(255, 255, 255, 0.82)' : 'rgba(6, 11, 24, 0.78)');
    const pillHoverBg = mainTheme.pillHoverBg || (isLight ? 'rgba(255, 255, 255, 0.96)' : 'rgba(10, 18, 38, 0.92)');
    const pillText = mainTheme.pillTextColor || (isLight ? '#0f172a' : '#f8fafc');
    const pillBorder = mainTheme.pillBorder || (isLight ? 'rgba(15, 23, 42, 0.16)' : 'rgba(255, 255, 255, 0.16)');
    const preCodeBg = isLight ? `rgba(${overlayRgb}, 0.72)` : `rgba(${overlayRgb}, 0.56)`;

    const sidebarEnhanceCss = (mainTheme.sidebarEnhanceText || isLight) ? `
      .agy-shell .bg-sidebar a,
      .agy-shell .bg-sidebar span,
      .agy-shell .bg-sidebar button {
        color: ${isLight ? uiInk : 'inherit'};
        text-shadow: ${isLight ? 'none' : '0 1px 3px rgba(0, 0, 0, 0.88)'};
      }
      .agy-shell .bg-sidebar .text-muted-foreground,
      .agy-shell .bg-sidebar .text-secondary-foreground {
        color: ${uiMutedInk} !important;
      }
    ` : '';

    const ar = '.agy-shell [data-testid="agent-response"]';
    const ct = '.agy-shell [data-testid="cascade-system-message-toolbar"]';
    const uf = '.agy-shell [data-testid="user-message"] [data-testid="user-input-step"] > div.flex.flex-row.items-center.justify-end';
    const aiCardCss = mainTheme.aiCardBg ? `
      ${ar} {
        background: ${mainTheme.aiCardBg} !important;
        ${isLight ? `color: ${uiInk} !important;` : ''}
        backdrop-filter: none !important;
        border: 1px solid ${mainTheme.aiCardBorder || (isLight ? 'rgba(15, 23, 42, 0.12)' : 'rgba(255, 255, 255, 0.1)')} !important;
        border-radius: 14px !important;
        padding: 12px 16px !important;
        box-shadow: ${isLight ? '0 4px 14px rgba(15, 23, 42, 0.08)' : '0 4px 14px rgba(0, 0, 0, 0.28)'} !important;
        box-sizing: border-box !important;
        overflow: hidden !important;
      }
      ${ar}[data-agy-wp-resp="empty"] {
        background: transparent !important;
        border-color: transparent !important;
        border-width: 0 !important;
        box-shadow: none !important;
        padding: 0 !important;
      }
      .agy-shell [data-agy-wp-status-card="1"] {
        display: block !important;
        width: 100% !important;
        max-width: 100% !important;
        background: ${mainTheme.aiCardBg} !important;
        ${isLight ? `color: ${uiInk} !important;` : ''}
        backdrop-filter: none !important;
        border: 1px solid ${mainTheme.aiCardBorder || (isLight ? 'rgba(15, 23, 42, 0.12)' : 'rgba(255, 255, 255, 0.1)')} !important;
        border-radius: 14px !important;
        padding: 10px 16px !important;
        margin-top: 4px !important;
        box-shadow: ${isLight ? '0 4px 14px rgba(15, 23, 42, 0.08)' : '0 4px 14px rgba(0, 0, 0, 0.28)'} !important;
        box-sizing: border-box !important;
      }
      ${ct} {
        padding-left: 0 !important;
        padding-right: 0 !important;
      }
      ${ct} > div,
      ${uf} {
        width: fit-content !important;
        max-width: 100% !important;
        background: ${isLight ? 'rgba(255, 255, 255, 0.78)' : `rgba(${overlayRgb}, 0.62)`} !important;
        border: 1px solid ${isLight ? 'rgba(15, 23, 42, 0.12)' : 'rgba(255, 255, 255, 0.12)'} !important;
        border-radius: 10px !important;
        box-shadow: ${isLight ? '0 2px 10px rgba(15, 23, 42, 0.08)' : '0 2px 10px rgba(0, 0, 0, 0.26)'} !important;
      }
      ${ct} > div {
        margin: 6px 0 0 0 !important;
        padding: 3px 10px !important;
      }
      ${uf} {
        margin-top: 2px !important;
        padding: 2px 8px !important;
      }
      ${ct} .text-muted-foreground,
      ${ct} button,
      ${ct} span,
      ${uf} .text-muted-foreground,
      ${uf} button,
      ${uf} span {
        color: ${uiMutedInk} !important;
        text-shadow: ${isLight ? 'none' : '0 1px 2px rgba(0, 0, 0, 0.7)'};
      }
      ${ct} button:hover,
      ${uf} button:hover {
        color: ${uiInk} !important;
      }
      ${ar} .md-table-bleed,
      ${ar} .md-table-host {
        width: 100% !important;
        min-width: 0 !important;
        max-width: 100% !important;
        margin-left: 0 !important;
        margin-right: 0 !important;
        margin-inline: 0 !important;
        left: auto !important;
        right: auto !important;
        transform: none !important;
        box-sizing: border-box !important;
      }
      ${ar} .md-table-scroll,
      ${ar} .agy-wp-table-scroll-wrap {
        display: block !important;
        width: 100% !important;
        min-width: 0 !important;
        max-width: 100% !important;
        overflow-x: auto !important;
        overflow-y: hidden !important;
        padding-left: 0 !important;
        padding-right: 0 !important;
        padding-bottom: 2px !important;
        box-sizing: border-box !important;
        scrollbar-width: auto !important;
        scrollbar-color: auto !important;
      }
      ${ar} .md-table-frame {
        width: fit-content !important;
        min-width: 100% !important;
        max-width: none !important;
        margin: 0 !important;
        transform: none !important;
        box-sizing: border-box !important;
      }
      ${ar} .md-table-scroll::-webkit-scrollbar,
      ${ar} .agy-wp-table-scroll-wrap::-webkit-scrollbar {
        height: 8px !important;
        display: block !important;
      }
      ${ar} .md-table-scroll::-webkit-scrollbar-track,
      ${ar} .agy-wp-table-scroll-wrap::-webkit-scrollbar-track {
        background: ${isLight ? 'rgba(15, 23, 42, 0.06)' : 'rgba(255, 255, 255, 0.06)'} !important;
        border-radius: 9999px !important;
      }
      ${ar} .md-table-scroll::-webkit-scrollbar-thumb,
      ${ar} .agy-wp-table-scroll-wrap::-webkit-scrollbar-thumb {
        background: ${isLight ? 'rgba(15, 23, 42, 0.34)' : 'rgba(148, 163, 184, 0.48)'} !important;
        border-radius: 9999px !important;
      }
      ${ar} .md-table-scroll::-webkit-scrollbar-thumb:hover,
      ${ar} .agy-wp-table-scroll-wrap::-webkit-scrollbar-thumb:hover {
        background: ${isLight ? 'rgba(15, 23, 42, 0.54)' : 'rgba(148, 163, 184, 0.72)'} !important;
      }
      ${ar} table {
        width: 100% !important;
        min-width: 100% !important;
        max-width: none !important;
        margin: 0 !important;
        table-layout: auto !important;
        box-sizing: border-box !important;
      }
      ${ar} th,
      ${ar} td {
        max-width: none !important;
        white-space: normal !important;
        word-break: normal !important;
        overflow-wrap: break-word !important;
        padding: 8px 12px !important;
      }
      ${ar} td .inline-pill-wrap,
      ${ar} th .inline-pill-wrap {
        min-width: 0 !important;
      }
      ${isLight ? `
      .agy-shell [data-main-content-body="true"]${ptGuard},
      ${ar} p, ${ar} li, ${ar} span, ${ar} code,
      ${ar} h1, ${ar} h2, ${ar} h3, ${ar} h4,
      ${ar} strong, ${ar} td, ${ar} th {
        color: ${uiInk};
      }
      ` : ''}
      .agy-shell [data-main-content-body="true"]${ptGuard} h1,
      .agy-shell [data-main-content-body="true"]${ptGuard} h2 {
        text-shadow: ${isLight ? 'none' : '0 2px 10px rgba(0, 0, 0, 0.85)'};
      }
    ` : '';

    syncMediaLayer(st, mainTheme, wpUrl, wpVideoUrl, isVideoMode, overlayRgb, darknessAlpha, st.chatBlur, opts.debounceSave ? 50 : 0);
    if (typeof hookShellMetrics === 'function') {
      hookShellMetrics(true);
    }

    const spb = `.agy-shell [data-side-panel-body="true"]${ptGuard}`;
    const sp = `body:not([data-has-browser-hole="true"]) ${spb}:not([data-has-browser-hole="true"]):not([data-agy-wp-has-hole="1"])`;
    const sidePanelCss = `
      ${sp} {
        background: ${mainTheme.aiCardBg || `rgba(${overlayRgb}, 0.72)`} !important;
        ${isLight ? `color: ${uiInk} !important;` : ''}
        backdrop-filter: none !important;
        border-left: 1px solid ${mainTheme.aiCardBorder || (isLight ? 'rgba(15, 23, 42, 0.14)' : 'rgba(255, 255, 255, 0.14)')} !important;
        box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.04) !important;
      }
      ${sp} pre {
        background: ${preCodeBg} !important;
        border: 1px solid ${mainTheme.aiCardBorder || (isLight ? 'rgba(15, 23, 42, 0.14)' : 'rgba(255, 255, 255, 0.14)')} !important;
        border-radius: 10px !important;
      }
      ${spb} h1, ${spb} h2, ${spb} h3, ${spb} h4 {
        ${isLight ? `color: ${uiInk} !important;` : ''}
        text-shadow: ${isLight ? 'none' : '0 1px 6px rgba(0, 0, 0, 0.85)'};
      }
    `;

    const chromeDarkOverlay = darknessAlpha > 0
      ? `background-image: linear-gradient(rgba(0, 0, 0, ${darknessAlpha}), rgba(0, 0, 0, ${darknessAlpha})) !important;`
      : 'background-image: none !important;';

    const tb = '.agy-shell [class*="@container/titlebar"]';
    const tbBar = `${tb} [data-testid="pane-titlebar-toolbar"]`;
    const headerCss = `
      .agy-shell [data-main-content-header],
      ${tb} {
        background-color: ${mainTheme.headerBg || 'rgba(10, 14, 24, 0.28)'} !important;
        ${chromeDarkOverlay}
        backdrop-filter: none !important;
        border-bottom: 1px solid ${mainTheme.headerBorder || 'rgba(167, 139, 250, 0.12)'} !important;
      }
      ${tb} [data-testid="breadcrumb-segment"],
      ${tbBar} button,
      ${tbBar} span {
        color: ${uiInk} !important;
        text-shadow: ${uiShadow};
      }
      ${tbBar} button.border {
        background: ${isLight ? 'rgba(255, 255, 255, 0.56)' : 'rgba(6, 11, 24, 0.36)'} !important;
        border-color: ${pillBorder} !important;
      }
    `;

    const sidebarOuterCss = `
      .agy-shell aside,
      .agy-shell [data-sidebar="true"],
      .agy-shell .bg-sidebar:not(.surface-opaque) {
        background-color: ${sidebarBg} !important;
        ${chromeDarkOverlay}
        backdrop-filter: none !important;
      }
      .agy-shell [data-testid="title-menu-bar"] .surface-opaque,
      .agy-shell .surface-opaque.bg-sidebar,
      .agy-shell [role="menu"].surface-opaque,
      .agy-shell [role="listbox"].surface-opaque {
        background-color: ${isLight ? 'rgba(255, 255, 255, 0.92)' : `rgba(${overlayRgb}, 0.90)`} !important;
        background-image: linear-gradient(${isLight ? 'rgba(255, 255, 255, 0.78), rgba(255, 255, 255, 0.78)' : `rgba(${overlayRgb}, 0.76), rgba(${overlayRgb}, 0.76)`}), var(--agy-wp-ambient-bg, none) !important;
        background-attachment: fixed !important;
        background-size: cover !important;
        background-position: center center !important;
        background-repeat: no-repeat !important;
        border-color: ${mainTheme.borderColor || (isLight ? 'rgba(15, 23, 42, 0.14)' : 'rgba(255, 255, 255, 0.16)')} !important;
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.48) !important;
      }
    `;

    const sr = 'body[data-agy-theme] .agy-shell .agy-sidebar-row';
    const ch = 'body[data-agy-theme] .agy-shell [data-testid="conversation-row-history"] .agy-row-actions';
    const bt = '.surface-composer > :not(.surface-composer-card) [data-testid="input-box-bottom-toolbar"]';
    const sb = '.agy-shell .bg-sidebar';
    const sc = '.surface-composer-card';
    const sa = `${sb} .agy-sidebar-row[data-selected="true"],${sb} [data-testid="conversation-row-sidebar"][data-selected="true"]`;
    const ubP = 'html[data-agy-user-bubble]';
    const ubS = '.agy-shell [data-testid="user-input-step"]';
    const ubM = '[data-testid="user-message-bubble"]';
    const pillS = (sfx) => [
      `.surface-composer [data-testid="project-selector-trigger"]${sfx}`,
      `.surface-composer [data-testid="branch-pill-trigger"]${sfx}`,
      `.surface-composer [aria-label="Select Environment"]${sfx}`,
      `${bt} button${sfx}`,
      `${bt} [role="button"]${sfx}`
    ].join(',');
    const nextStyleCss = compactCss(`
      ${wpCss}
      ${sidebarOuterCss}
      ${sb} .bg-sidebar,
      .agy-shell [data-sidebar="true"] .bg-sidebar,
      ${sb} [class*="group/headerbtn"],
      ${sb} [class*="group/section-header"] {
        background: transparent !important;
        backdrop-filter: none !important;
      }
      ${sb} .agy-wp-scrolled > .w-full.relative > .bg-sidebar[style*="position: sticky"] {
        opacity: 0 !important;
        pointer-events: none !important;
        transition: opacity 0.14s ease !important;
      }
      ${sb} [class*="group/header"]:not([class*="group/headerbtn"]) {
        border-radius: 7px !important;
      }
      ${sb} [class*="group/header"]:not([class*="group/headerbtn"]):hover,
      ${sb} a:hover,
      body[data-agy-theme] ${sb} .agy-sidebar-row:hover {
        background: ${sidebarHoverBg} !important;
      }
      ${sa} {
        background: ${sidebarActiveBg} !important;
        border: 1px solid ${mainTheme.borderColor || (isLight ? 'rgba(37, 99, 235, 0.34)' : 'rgba(167, 139, 250, 0.36)')} !important;
        box-shadow: 0 2px 8px ${isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(0, 0, 0, 0.24)'} !important;
      }
      ${sb} [data-testid="new-conversation-button"] {
        background: ${isLight ? 'rgba(255, 255, 255, 0.58)' : 'rgba(255, 255, 255, 0.08)'} !important;
        box-shadow: ${isLight ? 'inset 0 1px 0 rgba(255, 255, 255, 0.85), inset 0 0 0 1px rgba(15, 23, 42, 0.14), 0 2px 6px rgba(15, 23, 42, 0.06)' : 'inset 0 1px 0 rgba(255, 255, 255, 0.14), inset 0 0 0 1px rgba(255, 255, 255, 0.16), 0 2px 6px rgba(0, 0, 0, 0.24)'} !important;
      }
      ${sb} [data-testid="new-conversation-button"]:hover {
        background: ${isLight ? 'rgba(255, 255, 255, 0.78)' : 'rgba(255, 255, 255, 0.14)'} !important;
      }
      ${sb} [class*="group/headerbtn"],
      ${sb} [class*="group/headerbtn"]:hover,
      ${sb} [class*="group/headerbtn"] button {
        background: transparent !important;
        border-radius: 7px !important;
      }
      ${sb} .agy-sidebar-row > a:hover {
        background: transparent !important;
      }
      ${sr} .agy-row-actions,
      ${sr} .agy-row-actions:not([data-flow-actions="true"])::before,
      ${sr} .agy-row-shortcut-badge,
      ${sr} .agy-row-shortcut-badge::before,
      ${ch},
      ${ch}:not([data-flow-actions="true"])::before,
      ${ch}::before {
        ${trans}
        box-shadow: none !important;
      }
      .agy-shell .agy-sidebar-row:hover > .pointer-events-none.grow {
        padding-right: 36px;
      }
      ${sidebarEnhanceCss}
      ${aiCardCss}
      ${sidePanelCss}
      ${headerCss}

      .agy-button-custom.border.border-border {
        background: ${btnBg} !important;
        border-color: ${mainTheme.borderColor} !important;
        box-shadow: 0 2px 12px rgba(0, 0, 0, 0.25) !important;
      }

      ${ubP} body[data-agy-theme] ${ubS} .agy-user-bubble-frame,
      ${ubP} ${ubS} .agy-user-bubble-frame,
      body[data-agy-theme] .agy-shell .agy-user-bubble-frame,
      .agy-shell .agy-user-bubble-frame {
        ${trans}
        border: none !important;
        border-radius: 14px !important;
        box-shadow: none !important;
        position: relative !important;
        overflow: visible !important;
        padding: 0 !important;
      }
      ${ubP} body[data-agy-theme] ${ubS} ${ubM},
      ${ubP} ${ubS} ${ubM},
      body[data-agy-theme] .agy-shell .agy-user-bubble,
      .agy-shell ${ubM},
      .agy-shell .agy-user-bubble {
        background: ${isLight ? 'rgba(219, 234, 254, 0.74)' : 'rgba(25, 38, 64, 0.68)'} !important;
        background-color: ${isLight ? 'rgba(219, 234, 254, 0.74)' : 'rgba(25, 38, 64, 0.68)'} !important;
        background-image: none !important;
        backdrop-filter: none !important;
        border: 1px solid ${isLight ? 'rgba(59, 130, 246, 0.28)' : 'rgba(96, 165, 250, 0.34)'} !important;
        border-radius: 14px !important;
        padding: 8px 16px !important;
        color: ${isLight ? '#0f172a' : '#f8fafc'} !important;
        box-shadow: ${isLight ? '0 4px 14px rgba(15, 23, 42, 0.08)' : '0 4px 14px rgba(0, 0, 0, 0.28)'} !important;
        overflow: visible !important;
        font-weight: 450 !important;
      }
      ${ubP}[data-agy-bubble-fg] body[data-agy-theme] ${ubS} ${ubM},
      ${ubP}[data-agy-bubble-fg] body[data-agy-theme] ${ubS} ${ubM} *,
      body[data-agy-theme] .agy-shell .agy-user-bubble *,
      .agy-shell ${ubM} * {
        color: ${isLight ? '#0f172a' : '#f8fafc'} !important;
      }
      .surface-composer {
        background: ${inputOuterBorder} !important;
        border-radius: ${isLiquidGlass ? '20px' : '16px'} !important;
        padding: 1.5px !important;
        box-shadow: ${inputOuterShadow} !important;
        position: relative !important;
      }
      ${sc} {
        background: ${inputCardBg} !important;
        backdrop-filter: none !important;
        border-radius: ${isLiquidGlass ? '18.5px' : '14.5px'} !important;
        border: ${inputInnerBorder} !important;
        box-shadow: ${inputInnerShadow} !important;
        ${isLight ? '--foreground:#0f172a;--secondary-foreground:#1e293b;--muted-foreground:#334155;--secondary:rgba(15,23,42,0.08);--success:#15803d;--warning:#b45309;color:#0f172a!important;caret-color:#0f172a!important;' : ''}
      }
      ${isLight ? `
      ${sc} [contenteditable],${sc} textarea,${sc} input{color:#0f172a!important;caret-color:#0f172a!important}
      ${sc} p.pointer-events-none{color:#475569!important;opacity:.86!important}
      ${sc} .text-secondary-foreground:not([style*="color"]),${sc} .text-muted-foreground:not([style*="color"]),${sc} button:not(.bg-foreground):not([style*="color"]){color:#1e293b!important}
      .surface-composer ${sc} .bg-foreground{background-color:#0f172a!important;color:#f8fafc!important}
      .surface-composer ${sc} .bg-foreground button,.surface-composer ${sc} .bg-foreground svg{color:#f8fafc!important}
      ${sc} .opacity-50{opacity:.72!important}
      ` : ''}
      ${pillS('')} {
        background: ${pillBg} !important;
        color: ${pillText} !important;
        border: 1px solid ${pillBorder} !important;
        border-radius: 9999px !important;
        font-weight: 500 !important;
        box-shadow: 0 1px 6px rgba(0, 0, 0, 0.22) !important;
        margin: 1px 2px !important;
        transition: background-color 0.15s ease, border-color 0.15s ease !important;
      }
      ${pillS(':hover')} {
        background: ${pillHoverBg} !important;
        border-color: ${mainTheme.borderColor} !important;
        color: ${pillText} !important;
      }
      ${pillS(' *')} {
        color: ${pillText} !important;
      }

      ${sharedStudioAndBtnCss}
    `);

    if (window.__AGY_WP_LAST_STYLE_CSS__ !== nextStyleCss) {
      window.__AGY_WP_LAST_STYLE_CSS__ = nextStyleCss;
      styleEl.textContent = nextStyleCss;
    }

    const tboKey = `${st.wpEnabled ? 1 : 0}:${isLight ? 1 : 0}`;
    if (window.__AGY_WP_LAST_TBO_KEY__ !== tboKey) {
      window.__AGY_WP_LAST_TBO_KEY__ = tboKey;
      scheduleTitleBarSync(st);
    }
  }

  function syncTitleBarOverlay(stOverride) {
    const st = stOverride || getState();
    const activeTh = getEffectiveTheme(st) || {};
    if (window.electronNative && typeof window.electronNative.setTitleBarOverlay === 'function') {
      try {
        window.electronNative.setTitleBarOverlay({
          color: st.wpEnabled ? '#00000000' : '#111114',
          symbolColor: (st.wpEnabled && activeTh.isLight) ? '#0f172a' : '#f8fafc'
        });
      } catch (e) {}
    }
  }

  function clearTitleBarTimers() {
    if (Array.isArray(window.__AGY_WP_TBO_TIMERS__)) {
      window.__AGY_WP_TBO_TIMERS__.forEach((id) => clearTimeout(id));
    }
    window.__AGY_WP_TBO_TIMERS__ = [];
  }

  function scheduleTitleBarSync(stOverride) {
    clearTitleBarTimers();
    const st = stOverride || getState();
    syncTitleBarOverlay(st);
    [300, 900, 2000, 4000, 7000].forEach((ms) => {
      window.__AGY_WP_TBO_TIMERS__.push(setTimeout(() => syncTitleBarOverlay(), ms));
    });
  }

  function cleanupWallpaper() {
    clearTitleBarTimers();
    if (window.__AGY_WP_SAVE_TIMER__) {
      clearTimeout(window.__AGY_WP_SAVE_TIMER__);
      window.__AGY_WP_SAVE_TIMER__ = 0;
    }
    if (window.__AGY_WP_BLUR_TIMER__) {
      clearTimeout(window.__AGY_WP_BLUR_TIMER__);
      window.__AGY_WP_BLUR_TIMER__ = 0;
    }
    if (window.__AGY_WP_OBSERVER__) {
      try { window.__AGY_WP_OBSERVER__.disconnect(); } catch (e) {}
      window.__AGY_WP_OBSERVER__ = null;
    }
    window.__AGY_WP_OBSERVER_TARGET__ = null;
    if (window.__AGY_WP_TICK_RAF__) {
      cancelAnimationFrame(window.__AGY_WP_TICK_RAF__);
      window.__AGY_WP_TICK_RAF__ = 0;
    }
    if (window.__AGY_WP_TICK_TIMER__) {
      clearTimeout(window.__AGY_WP_TICK_TIMER__);
      window.__AGY_WP_TICK_TIMER__ = 0;
    }
    if (window.__AGY_WP_SHELL_RO__) {
      try { window.__AGY_WP_SHELL_RO__.disconnect(); } catch (e) {}
      window.__AGY_WP_SHELL_RO__ = null;
    }
    window.__AGY_WP_HOLE_EL__ = null;
    window.__AGY_WP_LAST_HOLE_ATTR__ = '';
    if (window.__AGY_WP_AC__) {
      try { window.__AGY_WP_AC__.abort(); } catch (e) {}
    }
    if (window.__AGY_WP_MODAL_AC__) {
      try { window.__AGY_WP_MODAL_AC__.abort(); } catch (e) {}
      window.__AGY_WP_MODAL_AC__ = null;
    }
    revokeAllBlobs();
    invalidateStateCache();
    window.__AGY_WP_METRICS_STATE__ = null;
    window.__AGY_WP_LAST_METRICS_CSS__ = '';
    window.__AGY_WP_LAST_STYLE_CSS__ = '';
    window.__AGY_WP_LAST_TBO_KEY__ = '';
    window.__AGY_WP_STORAGE_SYNCED__ = false;
    document.querySelectorAll('.agy-wp-table-scroll-wrap').forEach((el) => el.classList.remove('agy-wp-table-scroll-wrap'));
    document.querySelectorAll('[data-agy-wp-tbl-wrapped]').forEach((el) => delete el.dataset.agyWpTblWrapped);
    document.querySelectorAll('[data-agy-wp-has-hole]').forEach((el) => delete el.dataset.agyWpHasHole);
    document.querySelectorAll('[data-agy-wp-resp]').forEach((el) => delete el.dataset.agyWpResp);
    document.querySelectorAll('[data-agy-wp-status-card]').forEach((el) => delete el.dataset.agyWpStatusCard);
    releaseVideoDecoder(document.getElementById('agy-wp-video'));
    ['agy-wp-bg', 'agy-wp-style', 'agy-wp-metrics', 'agy-wp-sidebar-btn', 'agy-wp-modal-backdrop'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.remove();
    });
    const shell = findActiveShell();
    if (shell) {
      delete shell.dataset.agyWpHoleActive;
      shell.style.removeProperty('--agy-wp-hole-clip');
    }
    if (window.electronNative && typeof window.electronNative.setTitleBarOverlay === 'function') {
      try {
        window.electronNative.setTitleBarOverlay({ color: '#111114', symbolColor: '#f8fafc' });
      } catch (e) {}
    }
  }

  function openStudioModal() {
    loadLazyModule('studio')
      .then((fn) => { if (typeof fn === 'function') fn(window.__AGY_WP_INTERNAL__); })
      .catch(() => {});
  }

  window.__agyWpApplyConfig = applyConfig;
  window.__agyWpCleanup = cleanupWallpaper;
  window.__agyWpOpenStudio = openStudioModal;
  window.__agyWpSetOccluded = (occluded) => {
    window.__AGY_WP_OCCLUDED__ = Boolean(occluded);
    syncVideoPlaybackState();
  };

  function findTitlebarAnchor() {
    const moreBtns = document.querySelectorAll('[data-testid="titlebar-more-actions"]');
    for (let i = 0; i < moreBtns.length; i++) {
      const el = moreBtns[i];
      if (el.parentElement && el.getBoundingClientRect().width > 0) {
        return { parent: el.parentElement, before: el };
      }
    }
    const toolbar = document.querySelector('[data-testid="pane-titlebar-toolbar"]');
    if (toolbar) {
      const inner = toolbar.firstElementChild || toolbar;
      return { parent: inner, before: inner.firstElementChild || null };
    }
    return null;
  }

  function injectSidebarButton() {
    let btn = document.getElementById('agy-wp-sidebar-btn');
    if (
      btn
      && btn.isConnected
      && btn.nextElementSibling
      && btn.nextElementSibling.getAttribute('data-testid') === 'titlebar-more-actions'
    ) {
      return;
    }

    const loc = findTitlebarAnchor();
    if (!loc || !loc.parent) return;

    if (btn) {
      if (btn.parentNode !== loc.parent || btn.nextElementSibling !== loc.before) {
        loc.parent.insertBefore(btn, loc.before);
      }
      return;
    }

    btn = document.createElement('button');
    btn.id = 'agy-wp-sidebar-btn';
    btn.type = 'button';
    btn.setAttribute('aria-label', 'Wallpaper');
    btn.setAttribute('title', 'Wallpaper');
    btn.setAttribute('data-no-drag', '');
    btn.className = 'agy-button agy-button-icon-lg inline-flex items-center justify-center font-medium transition-colors select-none outline-none cursor-pointer h-7 w-7 shrink-0 rounded-lg bg-transparent text-secondary-foreground hover:text-foreground hover:bg-secondary focus-visible:text-foreground focus-visible:bg-secondary';
    btn.style.cssText = 'background:transparent;border:none;app-region:no-drag;-webkit-app-region:no-drag;';
    btn.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="pointer-events-none" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>
    `;
    loc.parent.insertBefore(btn, loc.before);
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openStudioModal();
    });
  }

  function hookSidebarScroll() {
    if (!window.__AGY_WP_AC__) return;
    const scrollers = document.querySelectorAll('.agy-shell .bg-sidebar .overflow-y-auto');
    scrollers.forEach((sc) => {
      if (sc.dataset.agyWpScrollBound) return;
      sc.dataset.agyWpScrollBound = '1';
      const sync = () => sc.classList.toggle('agy-wp-scrolled', sc.scrollTop > 2);
      sync();
      sc.addEventListener('scroll', sync, { passive: true, signal: window.__AGY_WP_AC__.signal });
    });
  }

  function syncShellMetrics() {
    const shell = findActiveShell();
    if (!shell) return;
    const st = getState();
    if (!st.modEnabled) return;
    const ms = window.__AGY_WP_METRICS_STATE__ || (window.__AGY_WP_METRICS_STATE__ = {
      ambientBg: '',
      holeClip: ''
    });

    const hasHoleAttr = document.body.getAttribute('data-has-browser-hole') === 'true';
    const holeEl = hasHoleAttr ? shell.querySelector('[data-browser-hole]:not([data-browser-hole="false"])') : null;
    if (holeEl) {
      if (window.__AGY_WP_SHELL_RO__ && window.__AGY_WP_HOLE_EL__ !== holeEl) {
        try { window.__AGY_WP_SHELL_RO__.observe(holeEl); } catch (e) {}
        window.__AGY_WP_HOLE_EL__ = holeEl;
      }
      const hRect = holeEl.getBoundingClientRect();
      if (hRect.width > 1 && hRect.height > 1) {
        const shellRect = shell.getBoundingClientRect();
        const l = Math.max(0, Math.round(hRect.left - shellRect.left));
        const t = Math.max(0, Math.round(hRect.top - shellRect.top));
        const r = Math.max(l, Math.round(hRect.right - shellRect.left));
        const b = Math.max(t, Math.round(hRect.bottom - shellRect.top));
        ms.holeClip = `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${l}px ${t}px, ${r}px ${t}px, ${r}px ${b}px, ${l}px ${b}px, ${l}px ${t}px)`;
        shell.dataset.agyWpHoleActive = '1';
        flushMetricsStyle();
        return;
      }
    }
    window.__AGY_WP_HOLE_EL__ = null;
    delete shell.dataset.agyWpHoleActive;
    ms.holeClip = '';

    const sideBody = shell.querySelector('[data-side-panel-body="true"]');
    if (sideBody) {
      if (hasHoleAttr && sideBody.querySelector('[data-browser-hole]:not([data-browser-hole="false"])')) {
        sideBody.dataset.agyWpHasHole = '1';
      } else if (sideBody.dataset.agyWpHasHole) {
        delete sideBody.dataset.agyWpHasHole;
      }
    }
    flushMetricsStyle();
  }

  function syncAgentResponseCards() {
    // Phase 1: Batch all layout reads before any DOM attribute writes (zero layout thrashing)
    const cards = document.querySelectorAll('.agy-shell [data-testid="agent-response"]');
    const toEmpty = [];
    const toVisible = [];
    for (let i = 0; i < cards.length; i++) {
      const el = cards[i];
      let hasVisible = false;
      for (let j = 0; j < el.children.length; j++) {
        const ch = el.children[j];
        if (ch.classList && (ch.classList.contains('sr-only') || ch.classList.contains('hidden'))) continue;
        if (ch.offsetHeight > 1 || (ch.tagName === 'svg' && ch.getBoundingClientRect().height > 1)) {
          hasVisible = true;
          break;
        }
      }
      if (!hasVisible) {
        if (el.dataset.agyWpResp !== 'empty') toEmpty.push(el);
      } else if (el.dataset.agyWpResp) {
        toVisible.push(el);
      }
    }

    const rawMarked = new Set();
    const shimmers = document.querySelectorAll('.agy-shell [data-main-content-body="true"] .shimmer-text-mask, .agy-shell [data-main-content-body="true"] .shimmer-text-content');
    for (let i = 0; i < shimmers.length; i++) {
      const s = shimmers[i];
      if (s.closest('[data-testid="agent-response"], [data-testid="user-message"], [data-agy-powertools-root]')) continue;
      let host = s;
      while (
        host.parentElement
        && !host.parentElement.hasAttribute('data-turn-content')
        && !host.parentElement.hasAttribute('data-main-content-body')
        && !host.parentElement.hasAttribute('data-testid')
      ) {
        host = host.parentElement;
      }
      if (host && host !== s && !host.hasAttribute('data-testid') && !host.closest('[data-testid="agent-response"], [data-testid="user-message"]')) {
        rawMarked.add(host);
      }
    }
    const latestTurn = document.querySelector('.agy-shell [data-turn-content="latest"]');
    if (latestTurn) {
      for (let i = 0; i < latestTurn.children.length; i++) {
        const ch = latestTurn.children[i];
        if (ch.tagName === 'FIELDSET' || ch.hasAttribute('data-testid') || ch.hasAttribute('data-agy-powertools-root')) continue;
        if (ch.classList && (ch.classList.contains('sr-only') || ch.classList.contains('hidden'))) continue;
        if (ch.querySelector('[data-testid="agent-response"], [data-testid="user-message"], [data-agy-powertools-root]')) continue;
        if (ch.offsetHeight > 1 && (ch.textContent || '').trim()) {
          rawMarked.add(ch);
        }
      }
    }
    // Keep only outermost containers so status cards never nest inside each other
    const marked = new Set();
    rawMarked.forEach((el) => {
      let p = el.parentElement;
      while (p) {
        if (rawMarked.has(p)) return;
        p = p.parentElement;
      }
      marked.add(el);
    });

    // Phase 2: Apply all DOM attribute mutations in one batch
    for (let i = 0; i < toEmpty.length; i++) toEmpty[i].dataset.agyWpResp = 'empty';
    for (let i = 0; i < toVisible.length; i++) delete toVisible[i].dataset.agyWpResp;
    document.querySelectorAll('.agy-shell [data-agy-wp-status-card]').forEach((el) => {
      if (!marked.has(el)) delete el.dataset.agyWpStatusCard;
    });
    marked.forEach((el) => {
      if (el.dataset.agyWpStatusCard !== '1') el.dataset.agyWpStatusCard = '1';
    });
  }

  function syncMarkdownTableWrappers() {
    const tables = document.querySelectorAll('.agy-shell [data-testid="agent-response"] table:not([data-agy-wp-tbl-wrapped])');
    for (let i = 0; i < tables.length; i++) {
      const tbl = tables[i];
      tbl.dataset.agyWpTblWrapped = '1';
      const parent = tbl.parentElement;
      if (parent && !parent.classList.contains('md-table-frame') && !parent.classList.contains('md-table-scroll')) {
        parent.classList.add('agy-wp-table-scroll-wrap');
      }
    }
  }

  function hookShellMetrics(force = false) {
    const shell = findActiveShell();
    if (!shell) return;
    if (!shell.dataset.agyWpTboMounted) {
      shell.dataset.agyWpTboMounted = '1';
      shell.style.removeProperty('--agy-wp-hole-clip');
      scheduleTitleBarSync();
    }
    const shellChanged = window.__AGY_WP_METRICS_SHELL__ !== shell;
    if (shellChanged && window.__AGY_WP_SHELL_RO__) {
      try { window.__AGY_WP_SHELL_RO__.disconnect(); } catch (e) {}
      window.__AGY_WP_SHELL_RO__ = null;
      window.__AGY_WP_HOLE_EL__ = null;
    }
    window.__AGY_WP_METRICS_SHELL__ = shell;
    if (!window.__AGY_WP_SHELL_RO__ && typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(syncShellMetrics);
      ro.observe(shell);
      window.__AGY_WP_SHELL_RO__ = ro;
    }
    const holeAttr = document.body ? (document.body.getAttribute('data-has-browser-hole') || '') : '';
    const holeAttrChanged = window.__AGY_WP_LAST_HOLE_ATTR__ !== holeAttr;
    window.__AGY_WP_LAST_HOLE_ATTR__ = holeAttr;
    if (force || shellChanged || holeAttrChanged) {
      syncShellMetrics();
    }
  }

  function tick(forceMetrics = false) {
    const st = getState();
    injectSidebarButton();
    if (!st.modEnabled) return;
    const hasMedia = Boolean((st.wpMode === 'video' && st.customVideo) || (st.wpMode === 'image' && st.customWp));
    if (hasMedia) {
      const liveLayer = document.getElementById('agy-wp-bg');
      const liveParent = liveLayer && liveLayer.tagName === 'AGY-WP-BG' ? liveLayer.parentElement : null;
      const layerMounted = Boolean(
        liveParent
        && liveParent.isConnected
        && liveParent.getAttribute('data-main-content-body') === 'true'
        && !liveParent.hasAttribute('data-agy-management-page')
      );
      if (!layerMounted) {
        const chatBody = findChatBody();
        if (chatBody) applyConfig({}, { skipSave: true });
      }
    }
    hookSidebarScroll();
    hookShellMetrics(forceMetrics);
    syncAgentResponseCards();
    syncMarkdownTableWrappers();
  }

  function scheduleTick(mutations) {
    const attrChanged = Array.isArray(mutations) && mutations.some((m) => m.type === 'attributes');
    if (attrChanged) {
      window.__AGY_WP_FORCE_METRICS__ = true;
      if (window.__AGY_WP_TICK_TIMER__) {
        clearTimeout(window.__AGY_WP_TICK_TIMER__);
        window.__AGY_WP_TICK_TIMER__ = 0;
      }
      if (!window.__AGY_WP_TICK_RAF__) {
        window.__AGY_WP_TICK_RAF__ = requestAnimationFrame(() => {
          window.__AGY_WP_TICK_RAF__ = 0;
          const force = Boolean(window.__AGY_WP_FORCE_METRICS__);
          window.__AGY_WP_FORCE_METRICS__ = false;
          tick(force);
        });
      }
      return;
    }
    if (window.__AGY_WP_TICK_RAF__ || window.__AGY_WP_TICK_TIMER__) return;
    if (!document.getElementById('agy-wp-sidebar-btn')) {
      window.__AGY_WP_TICK_RAF__ = requestAnimationFrame(() => {
        window.__AGY_WP_TICK_RAF__ = 0;
        tick(false);
      });
    } else {
      window.__AGY_WP_TICK_TIMER__ = setTimeout(() => {
        window.__AGY_WP_TICK_TIMER__ = 0;
        tick(false);
      }, 220);
    }
  }

  window.__AGY_WP_INTERNAL__ = {
    THEMES,
    THEME_KEYS,
    DEFAULT_THEME_KEY,
    STORAGE_THEME,
    STORAGE_BUBBLE,
    STORAGE_INPUT,
    STORAGE_BRIGHTNESS,
    STORAGE_CHAT_BLUR,
    STORAGE_MOD_ENABLED,
    STORAGE_WP_MODE,
    STORAGE_CUSTOM_WP,
    STORAGE_CUSTOM_VIDEO,
    STORAGE_SAVED_IMAGES,
    STORAGE_SAVED_VIDEOS,
    STORAGE_LANG,
    STORAGE_AUTO_COLOR,
    CHECK_SVG,
    INPUT_STYLES,
    escapeHtml,
    detectUiLang,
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
  };

  invalidateStateCache();
  clearTitleBarTimers();
  if (window.__AGY_WP_TICK_RAF__) {
    cancelAnimationFrame(window.__AGY_WP_TICK_RAF__);
    window.__AGY_WP_TICK_RAF__ = 0;
  }
  if (window.__AGY_WP_TICK_TIMER__) {
    clearTimeout(window.__AGY_WP_TICK_TIMER__);
    window.__AGY_WP_TICK_TIMER__ = 0;
  }
  if (window.__AGY_WP_SHELL_RO__) {
    try { window.__AGY_WP_SHELL_RO__.disconnect(); } catch (e) {}
    window.__AGY_WP_SHELL_RO__ = null;
  }
  if (window.__AGY_WP_AC__) {
    try { window.__AGY_WP_AC__.abort(); } catch (e) {}
  }
  if (window.__AGY_WP_MODAL_AC__) {
    try { window.__AGY_WP_MODAL_AC__.abort(); } catch (e) {}
    window.__AGY_WP_MODAL_AC__ = null;
  }
  if (window.__AGY_WP_SAVE_TIMER__) {
    clearTimeout(window.__AGY_WP_SAVE_TIMER__);
    window.__AGY_WP_SAVE_TIMER__ = 0;
  }
  if (window.__AGY_WP_BLUR_TIMER__) {
    clearTimeout(window.__AGY_WP_BLUR_TIMER__);
    window.__AGY_WP_BLUR_TIMER__ = 0;
  }

  window.__AGY_WP_AC__ = new AbortController();
  const sig = window.__AGY_WP_AC__.signal;
  window.addEventListener('storage', invalidateStateCache, { signal: sig });
  window.addEventListener('focus', () => {
    window.__AGY_WP_OCCLUDED__ = false;
    syncTitleBarOverlay();
    syncVideoPlaybackState();
  }, { signal: sig });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) syncTitleBarOverlay();
    syncVideoPlaybackState();
  }, { signal: sig });

  document.querySelectorAll('[data-agy-wp-scroll-bound]').forEach((el) => delete el.dataset.agyWpScrollBound);
  document.querySelectorAll('[data-agy-wp-tbo-mounted]').forEach((el) => delete el.dataset.agyWpTboMounted);
  ['agy-wp-modal-backdrop', 'agy-wp-sidebar-btn'].forEach((id) => {
    const stale = document.getElementById(id);
    if (stale) stale.remove();
  });

  window.__AGY_WP_HOLE_EL__ = null;
  window.__AGY_WP_LAST_HOLE_ATTR__ = '';
  window.__AGY_WP_METRICS_SHELL__ = null;
  window.__AGY_WP_LAST_STYLE_CSS__ = '';
  window.__AGY_WP_LAST_TBO_KEY__ = '';
  window.__AGY_WP_STORAGE_SYNCED__ = false;

  if (window.__AGY_WP_OBSERVER__) {
    window.__AGY_WP_OBSERVER__.disconnect();
    window.__AGY_WP_OBSERVER__ = null;
  }
  window.__AGY_WP_OBSERVER_TARGET__ = null;

  function attachObserver() {
    const observeRoot = document.body || document.documentElement;
    if (!observeRoot || window.__AGY_WP_OBSERVER_TARGET__ === observeRoot) return;
    if (window.__AGY_WP_OBSERVER__) {
      try { window.__AGY_WP_OBSERVER__.disconnect(); } catch (e) {}
    }
    window.__AGY_WP_OBSERVER__ = new MutationObserver(scheduleTick);
    window.__AGY_WP_OBSERVER__.observe(observeRoot, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-has-browser-hole', 'data-browser-hole']
    });
    window.__AGY_WP_OBSERVER_TARGET__ = observeRoot;
  }

  function bootstrapDom() {
    attachObserver();
    if (document.body && document.head) {
      applyConfig({}, { skipSave: true });
      tick(true);
    }
  }

  window.addEventListener('load', () => {
    bootstrapDom();
    scheduleTitleBarSync();
  }, { signal: sig });

  attachObserver();
  if (document.body && document.head) {
    applyConfig({}, { skipSave: true });
    tick(true);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrapDom, { once: true, signal: sig });
  }

  return 'agy-wallpaper Engine Ready!';
})();
