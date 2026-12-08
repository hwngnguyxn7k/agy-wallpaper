(() => {
  const THEMES = /*__THEMES_PLACEHOLDER__*/{};
  const BUILD_VER = /*__BUILD_VER_PLACEHOLDER__*/"dev";
  const THEME_KEYS = Object.keys(THEMES);
  const DEFAULT_THEME_KEY = THEME_KEYS[0] || 'Midnight Obsidian';

  const R = window.__AGY_WP_RT__ || (window.__AGY_WP_RT__ = {});
  const byId = (id) => document.getElementById(id);
  const qs = (s, root = document) => root.querySelector(s);
  const qsa = (s, root = document) => root.querySelectorAll(s);
  const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const setCors = (el, url) => {
    if (!/^(?:data|blob|file):/i.test(url)) el.crossOrigin = 'anonymous';
    else el.removeAttribute('crossorigin');
  };
  const revokeBlob = (u) => {
    if (typeof u === 'string' && u.startsWith('blob:')) { try { URL.revokeObjectURL(u); } catch (e) {} }
  };
  const putLru = (map, key, val, max) => {
    if (map.has(key)) map.delete(key);
    map.set(key, val);
    while (map.size > max) {
      const k = map.keys().next().value;
      revokeBlob(map.get(k));
      map.delete(k);
    }
  };

  if (R.modVer !== BUILD_VER) {
    R.modVer = BUILD_VER;
    R.loadedMods = {};
    if (R.paletteCache instanceof Map) R.paletteCache.clear();
  }

  function loadLazyModule(name) {
    const mods = R.loadedMods || (R.loadedMods = {});
    const globalKey = `__AGY_WP_LAZY_${name.toUpperCase()}__`;
    if (mods[name] === true && typeof window[globalKey] === 'function') return Promise.resolve(window[globalKey]);
    if (mods[name] && typeof mods[name].then === 'function') return mods[name];
    const base = window.__AGY_WP_MEDIA_URL__ ? String(window.__AGY_WP_MEDIA_URL__).replace(/\/+$/, '') : '';
    if (!base) return Promise.reject(new Error(`Media server base unavailable: ${name}`));
    const promise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = `${base}/engine/${name}.js?v=${encodeURIComponent(BUILD_VER)}`;
      s.async = true;
      s.onload = () => { s.remove(); mods[name] = true; resolve(window[globalKey]); };
      s.onerror = () => { s.remove(); delete mods[name]; reject(new Error(`Failed to load ${name}`)); };
      (document.head || document.documentElement).appendChild(s);
    });
    return (mods[name] = promise);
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

  const INPUT_STYLES = { default: 1, glass: 1, liquid_glass: 1 };

  function clampInt(val, min, max, fallback) {
    const n = parseInt(val, 10);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  }

  function detectUiLang() {
    const saved = lsGet(STORAGE_LANG);
    if (saved === 'vi' || saved === 'en') return saved;
    const initLang = window.__AGY_WP_INITIAL_CONFIG__ && window.__AGY_WP_INITIAL_CONFIG__.lang;
    if (initLang === 'vi' || initLang === 'en') return initLang;
    if (/^vi\b/i.test((document.documentElement && document.documentElement.lang) || '')) return 'vi';
    const navText = ((qs('[data-testid="sidebar-navigation-items"]') || qs('.bg-sidebar'))?.textContent || '').toLowerCase();
    return /h[ộo]i\s*tho[ạa]i\s*m[ớo]i|t[ựư]\s*đ[ộo]ng\s*h[óo]a|d[ựư]\s*[áa]n|c[àa]i\s*đ[ặa]t|t[uùỳ]y\s*ch[iỉ]nh/.test(navText) ? 'vi' : 'en';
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
      const raw = lsGet(storageKey);
      if (raw !== null) return normalizeSavedMediaList(JSON.parse(raw), fallbackLabel);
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
      : (lsGet(meta.activeStorageKey) ?? init[meta.activeInitKey] ?? '');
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

  function invalidateStateCache() {
    R.stateCache = null;
  }

  function getState() {
    if (R.stateCache) return R.stateCache;
    const init = window.__AGY_WP_INITIAL_CONFIG__ || {};
    const rawTheme = lsGet(STORAGE_THEME) || init.themeName || DEFAULT_THEME_KEY;
    const themeName = THEMES[rawTheme] ? rawTheme : DEFAULT_THEME_KEY;
    const rawBubble = lsGet(STORAGE_BUBBLE) || init.bubbleName || themeName;
    const bubbleName = THEMES[rawBubble] ? rawBubble : themeName;
    const rawInput = lsGet(STORAGE_INPUT) || init.inputStyle || 'glass';
    const inputStyle = INPUT_STYLES[rawInput] ? rawInput : 'glass';
    const brightness = clampInt(lsGet(STORAGE_BRIGHTNESS) ?? init.brightness, 0, 100, 75);
    const chatBlur = clampInt(lsGet(STORAGE_CHAT_BLUR) ?? init.chatBlur, 0, 100, 0);
    const storedMod = lsGet(STORAGE_MOD_ENABLED);
    const modEnabled = storedMod !== null
      ? storedMod !== 'false'
      : (init.modEnabled !== undefined ? Boolean(init.modEnabled) : (init.wpEnabled !== undefined ? Boolean(init.wpEnabled) : true));
    const storedMode = lsGet(STORAGE_WP_MODE);
    const wpMode = (storedMode === 'video' || storedMode === 'image') ? storedMode : (init.wpMode === 'video' ? 'video' : 'image');
    const rawCustomWp = lsGet(STORAGE_CUSTOM_WP);
    const customWp = rawCustomWp !== null ? rawCustomWp : (init.customWp || '');
    const rawCustomVid = lsGet(STORAGE_CUSTOM_VIDEO);
    const customVideo = rawCustomVid !== null ? rawCustomVid : (init.customVideo || '');
    const rawAuto = lsGet(STORAGE_AUTO_COLOR);
    const autoColor = rawAuto !== null ? rawAuto === 'true' : Boolean(init.autoColor);

    return (R.stateCache = {
      themeName, bubbleName, inputStyle, brightness, chatBlur, modEnabled, wpEnabled: modEnabled, wpMode,
      customWp, customVideo,
      savedImages: getMediaLibrary('image', init, customWp),
      savedVideos: getMediaLibrary('video', init, customVideo),
      lang: detectUiLang(),
      autoColor
    });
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

  const MAX_BLOB_CACHE = 16;
  const MAX_BLUR_CACHE = 4;

  function toShortBlobUrl(uri) {
    if (!uri || !uri.startsWith('data:') || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return uri;
    const cache = R.blobCache instanceof Map ? R.blobCache : (R.blobCache = new Map());
    const key = `${uri.slice(0, 80)}|${uri.length}|${uri.slice(-24)}`;
    const existing = cache.get(key);
    if (existing) {
      putLru(cache, key, existing, MAX_BLOB_CACHE);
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
      putLru(cache, key, objUrl, MAX_BLOB_CACHE);
      return objUrl;
    } catch (e) {
      return uri;
    }
  }

  function revokeAllBlobs() {
    for (const k of ['blobCache', 'blurCache']) {
      if (R[k] instanceof Map) {
        R[k].forEach(revokeBlob);
        R[k].clear();
      }
    }
  }

  function persistConfig(st, debounce = false) {
    if (R.saveTimer) { clearTimeout(R.saveTimer); R.saveTimer = 0; }
    const flush = () => {
      if (typeof window.agyWpSaveConfig === 'function') {
        try { window.agyWpSaveConfig(JSON.stringify(st)); } catch (e) {}
      }
    };
    if (debounce) {
      R.saveTimer = setTimeout(() => { R.saveTimer = 0; flush(); }, 200);
    } else {
      flush();
    }
  }

  function findActiveShell() {
    const all = qsa('.agy-shell');
    if (all.length <= 1) return all[0] || null;
    let best = all[0], bestArea = 0;
    for (let i = 0; i < all.length; i++) {
      const r = all[i].getBoundingClientRect();
      const area = r.width * r.height;
      if (area > bestArea) { bestArea = area; best = all[i]; }
    }
    return best;
  }

  function isNonChatPage(body) {
    if (!body) return false;
    if (body.hasAttribute('data-agy-management-page') || qs('[data-agy-management-page]', body)) return true;
    return /^\/(?:customizations|sidecars|automations|powertools|plugins|settings)\b/i.test(location.pathname || '');
  }

  function syncNonChatState(bodyOverride) {
    const shell = findActiveShell();
    const body = bodyOverride || (shell && qs('[data-main-content-body="true"]', shell));
    const nonChat = isNonChatPage(body);
    const prev = Boolean(R.nonChat);
    R.nonChat = nonChat;
    if (body) {
      if (nonChat) {
        if (body.dataset.agyWpNonChat !== '1') body.dataset.agyWpNonChat = '1';
      } else if (body.dataset.agyWpNonChat) {
        delete body.dataset.agyWpNonChat;
      }
    }
    const layer = byId('agy-wp-bg');
    if (layer) layer.classList.toggle('agy-wp-hidden', nonChat);
    if (prev !== nonChat) syncVideoPlaybackState();
    return nonChat;
  }

  function findChatBody() {
    const shell = findActiveShell();
    const body = shell && qs('[data-main-content-body="true"]', shell);
    if (!body || body.hasAttribute('data-agy-management-page') || qs('[data-agy-management-page]', body)) return null;
    return body;
  }

  function getMetricsState() {
    return R.metrics || (R.metrics = { ambientBg: '', holeClip: '', darknessAlpha: 0, chatFrost: '', shellBg: '' });
  }

  function flushMetricsStyle() {
    const ms = getMetricsState();
    const d = ms.darknessAlpha > 0 ? ms.darknessAlpha : 0;
    const darkGrad = d > 0 ? `linear-gradient(rgba(0,0,0,${d}),rgba(0,0,0,${d}))` : '';
    const bgBase = ms.ambientBg || ms.shellBg || '';
    const bgImg = bgBase ? (darkGrad ? `${darkGrad},${bgBase}` : bgBase) : '';
    let css = `.agy-shell{--agy-wp-chrome-dark:${darkGrad || 'none'};--agy-wp-chat-frost:${ms.chatFrost || 'transparent'};${ms.ambientBg ? `--agy-wp-ambient-bg:${ms.ambientBg};` : ''}${bgImg ? `background-image:${bgImg}!important;background-size:cover!important;background-position:center!important;background-repeat:no-repeat!important;` : ''}}`;
    if (ms.holeClip) {
      css += `body[data-has-browser-hole="true"] .agy-shell[data-agy-wp-hole-active="1"]{background:transparent!important;background-image:none!important}body[data-has-browser-hole="true"] .agy-shell[data-agy-wp-hole-active="1"]::before{clip-path:${ms.holeClip}!important}`;
    }
    if (css === R.metricsCss) return;
    R.metricsCss = css;
    let el = byId('agy-wp-metrics');
    if (!el) {
      el = document.createElement('style');
      el.id = 'agy-wp-metrics';
      (document.head || document.documentElement).appendChild(el);
    }
    el.textContent = css;
  }

  function syncAmbientBlur(srcUrl, tintBg, deferMs = 0) {
    if (R.blurTimer) { clearTimeout(R.blurTimer); R.blurTimer = 0; }
    const ms = getMetricsState();
    if (!srcUrl) {
      R.blurGen = (R.blurGen || 0) + 1;
      ms.ambientBg = '';
      flushMetricsStyle();
      return;
    }
    const cache = R.blurCache instanceof Map ? R.blurCache : (R.blurCache = new Map());
    const AMBIENT_W = 768;
    const key = `${srcUrl.slice(0, 64)}|${srcUrl.length}|${tintBg}|${AMBIENT_BLUR_PX}|${AMBIENT_W}|png`;
    const cached = cache.get(key);
    if (cached) {
      putLru(cache, key, cached, MAX_BLUR_CACHE);
      ms.ambientBg = `url("${cached}")`;
      flushMetricsStyle();
      return;
    }
    const gen = (R.blurGen = (R.blurGen || 0) + 1);
    const runBake = () => {
      if (R.blurGen !== gen) return;
      const img = new Image();
      setCors(img, srcUrl);
      img.onload = () => {
        if (R.blurGen !== gen) return;
        try {
          const w = AMBIENT_W;
          const h = Math.max(240, Math.round((img.naturalHeight || 1080) * (w / (img.naturalWidth || 1920))));
          const blurPx = Math.round(AMBIENT_BLUR_PX * (w / 384));
          const canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) return;
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          const pad = Math.ceil(blurPx * 2);
          const srcCanvas = document.createElement('canvas');
          srcCanvas.width = w + pad * 2; srcCanvas.height = h + pad * 2;
          const sctx = srcCanvas.getContext('2d');
          ctx.filter = `blur(${blurPx}px)`;
          if (sctx) {
            sctx.imageSmoothingEnabled = true;
            sctx.imageSmoothingQuality = 'high';
            sctx.drawImage(img, 0, 0, srcCanvas.width, srcCanvas.height);
            sctx.drawImage(img, pad, pad, w, h);
            ctx.drawImage(srcCanvas, -pad, -pad);
          } else {
            ctx.drawImage(img, 0, 0, w, h);
          }
          ctx.filter = 'none';
          srcCanvas.width = srcCanvas.height = 0;
          if (tintBg) { ctx.fillStyle = tintBg; ctx.fillRect(0, 0, w, h); }
          try {
            const B = [-7.5, 0.5, -5.5, 2.5, 4.5, -3.5, 6.5, -1.5, -4.5, 3.5, -6.5, 1.5, 7.5, -0.5, 5.5, -2.5];
            const id = ctx.getImageData(0, 0, w, h), px = id.data;
            for (let y = 0; y < h; y++) {
              const row = (y & 3) << 2, yOff = y * w;
              for (let x = 0; x < w; x++) {
                const d = B[row | (x & 3)] * 0.12;
                const p = (yOff + x) << 2;
                px[p] += d; px[p + 1] += d; px[p + 2] += d;
              }
            }
            ctx.putImageData(id, 0, 0);
          } catch (e) {}
          const applyBakedUrl = (bakedUrl) => {
            canvas.width = canvas.height = 0;
            if (R.blurGen !== gen) { revokeBlob(bakedUrl); return; }
            putLru(cache, key, bakedUrl, MAX_BLUR_CACHE);
            getMetricsState().ambientBg = `url("${bakedUrl}")`;
            flushMetricsStyle();
          };
          if (typeof canvas.toBlob === 'function' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
            canvas.toBlob((blob) => {
              applyBakedUrl(blob ? URL.createObjectURL(blob) : toShortBlobUrl(canvas.toDataURL('image/png')));
            }, 'image/png');
          } else {
            applyBakedUrl(toShortBlobUrl(canvas.toDataURL('image/png')));
          }
        } catch (e) {}
      };
      img.src = srcUrl;
    };
    if (deferMs > 0) R.blurTimer = setTimeout(() => { R.blurTimer = 0; runBake(); }, deferMs);
    else runBake();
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
    const l = Boolean(p.isLight);
    const z = p.zones || { top: { y: 0.2, std: 0.1 }, left: { y: 0.2, std: 0.1 }, center: { y: 0.2, std: 0.1 }, avgY: 0.2 };
    const pRgb = `${pr},${pg},${pb}`, sRgb = `${sr},${sg},${sb}`, oRgb = `${br},${bg},${bb}`;
    const rg = (c, a) => `rgba(${c},${a})`;
    const lift = (dr, dg, db, a) => `rgba(${Math.min(255, br + dr)},${Math.min(255, bg + dg)},${Math.min(255, bb + db)},${a})`;
    const zoneA = (zn, loL, kL, sL, hiL, loD, kD, sD, hiD) =>
      l ? clampF(loL + (1 - zn.y) * kL + zn.std * sL, loL, hiL) : clampF(loD + zn.y * kD + zn.std * sD, loD, hiD);
    const hA = zoneA(z.top, 0.44, 0.38, 0.32, 0.82, 0.24, 0.44, 0.35, 0.66);
    const sA = zoneA(z.left, 0.48, 0.38, 0.32, 0.84, 0.26, 0.44, 0.35, 0.68);
    const cA = zoneA(z.center, 0.56, 0.18, 0.16, 0.74, 0.58, 0.32, 0.28, 0.86);
    const iA = zoneA(z.center, 0.60, 0.28, 0.22, 0.86, 0.46, 0.32, 0.25, 0.78);
    const bA = l ? clampF(0.12 + z.center.std * 0.35, 0.12, 0.26) : clampF(0.18 + z.center.std * 0.45, 0.18, 0.36);
    return {
      isLight: l,
      primary: rgbToHex(pr, pg, pb),
      secondary: rgbToHex(sr, sg, sb),
      glow: rg(pRgb, l ? 0.2 : 0.28),
      bg: l
        ? `linear-gradient(145deg,rgba(255,255,255,.92) 0%,${rg(oRgb, 0.96)} 100%)`
        : `linear-gradient(145deg,${lift(12, 10, 14, 0.88)} 0%,${rg(oRgb, 0.94)} 100%)`,
      frameBg: `linear-gradient(135deg,${rg(pRgb, l ? 0.58 : 0.74)} 0%,${rg(sRgb, l ? 0.44 : 0.52)} 55%,${rg(pRgb, l ? 0.52 : 0.66)} 100%)`,
      uiTextColor: l ? '#0f172a' : 'rgba(248,250,252,.96)',
      uiMutedColor: l ? '#334155' : 'rgba(241,245,249,.88)',
      borderColor: rg(pRgb, l ? 0.3 : 0.38),
      innerBorder: l ? '1px solid rgba(15,23,42,.1)' : `1px solid ${rg(pRgb, 0.2)}`,
      overlayRgb: oRgb,
      pureBg: l
        ? `radial-gradient(circle at 75% 22%,${rg(pRgb, 0.2)} 0%,transparent 54%),radial-gradient(circle at 18% 82%,${rg(sRgb, 0.14)} 0%,transparent 50%),linear-gradient(160deg,#f8fafc 0%,rgb(${oRgb}) 100%)`
        : `radial-gradient(circle at 75% 25%,${rg(pRgb, 0.24)} 0%,transparent 55%),radial-gradient(circle at 20% 80%,${rg(sRgb, 0.16)} 0%,transparent 50%),linear-gradient(160deg,rgb(${oRgb}) 0%,#070910 100%)`,
      sidebarBg: rg(oRgb, sA),
      sidebarHoverBg: rg(pRgb, l ? 0.12 : 0.16),
      sidebarActiveBg: rg(pRgb, l ? 0.18 : 0.24),
      sidebarEnhanceText: true,
      aiCardBg: rg(oRgb, cA),
      aiCardBorder: l ? `rgba(15,23,42,${bA})` : rg(pRgb, bA),
      headerBg: rg(oRgb, hA),
      headerBorder: l ? 'rgba(15,23,42,.1)' : rg(pRgb, 0.16),
      btnBg: l ? 'rgba(255,255,255,.78)' : lift(18, 16, 22, 0.62),
      inputGlassBg: rg(oRgb, iA),
      modalBg: rg(l ? '15,23,42' : oRgb, 0.96),
      modalHeaderBg: l ? 'rgba(22,32,54,.92)' : lift(8, 8, 12, 0.92),
      cardBg: l ? 'rgba(20,30,50,.84)' : lift(6, 6, 10, 0.82),
      zoneMetrics: { avgY: +z.avgY.toFixed(2), hA, sA, cA, iA, isLight: l }
    };
  }

  function extractPaletteFromImage(imgUrl, cacheKey, onDone) {
    if (!imgUrl || !cacheKey) return;
    const cache = R.paletteCache instanceof Map ? R.paletteCache : (R.paletteCache = new Map());
    if (cache.has(cacheKey)) { if (onDone) onDone(cache.get(cacheKey)); return; }
    if (R.palettePending === cacheKey) return;
    R.palettePending = cacheKey;
    const clearPending = () => { if (R.palettePending === cacheKey) R.palettePending = ''; };
    const img = new Image();
    setCors(img, imgUrl);
    img.onload = () => {
      try {
        const w = 48, h = 27;
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h).data;
        c.width = c.height = 0;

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
            const y2 = yN * yN;
            if (py < 4) { zTop[0] += yN; zTop[1] += y2; zTop[2]++; }
            if (px < 11) { zLeft[0] += yN; zLeft[1] += y2; zLeft[2]++; }
            if (py >= 4 && px >= 11) { zMid[0] += yN; zMid[1] += y2; zMid[2]++; }
            const [hue, sat, lum] = rgbToHsl(r, g, b);
            if (sat < 0.14 || lum < 0.08 || lum > 0.92) continue;
            const weight = (sat * sat) * (1 - Math.abs(lum - 0.52) * 1.1);
            if (weight <= 0) continue;
            const rad = (hue * Math.PI) / 180;
            const bk = buckets[Math.floor(hue / 20) % 18];
            bk.w += weight; bk.hSin += Math.sin(rad) * weight; bk.hCos += Math.cos(rad) * weight;
            bk.s += sat * weight; bk.l += lum * weight;
          }
        }

        const zStat = (z) => {
          const y = z[2] ? z[0] / z[2] : 0.2;
          return { y, std: z[2] ? Math.sqrt(Math.max(0, z[1] / z[2] - y * y)) : 0 };
        };
        const avgY = pxCount ? ySum / pxCount : 0.2;
        const zones = { top: zStat(zTop), left: zStat(zLeft), center: zStat(zMid), avgY };
        const isLight = avgY > 0.66;
        const ranked = buckets.filter((bk) => bk.w > 0).sort((a, b) => b.w - a.w);
        const [avgH, avgS] = rgbToHsl(pxCount ? rSum / pxCount : 16, pxCount ? gSum / pxCount : 18, pxCount ? bSum / pxCount : 28);
        const bkHue = (bk) => ((Math.atan2(bk.hSin, bk.hCos) * 180) / Math.PI + 360) % 360;

        let pH = avgH, pS = Math.max(0.45, Math.min(0.82, avgS * 1.4));
        if (ranked.length > 0) {
          pH = bkHue(ranked[0]);
          pS = Math.max(0.50, Math.min(0.88, ranked[0].s / ranked[0].w));
        }
        let sH = (pH + 38) % 360, sS = Math.max(0.42, pS * 0.9);
        const second = ranked.find((bk) => {
          const diff = Math.min(Math.abs(bkHue(bk) - pH), 360 - Math.abs(bkHue(bk) - pH));
          return diff >= 32;
        });
        if (second) { sH = bkHue(second); sS = Math.max(0.45, Math.min(0.85, second.s / second.w)); }

        const base = isLight
          ? hslToRgb(pH, Math.min(0.18, pS * 0.25), 0.96)
          : hslToRgb(pH, Math.min(0.36, pS * 0.45), 0.085);
        const themeObj = buildAutoThemeFromPalette({
          primary: ensureWcagAccent(pH, pS, isLight ? 0.42 : 0.68, base, isLight),
          secondary: ensureWcagAccent(sH, sS, isLight ? 0.40 : 0.64, base, isLight),
          base, isLight, zones
        });

        while (cache.size >= 12) cache.delete(cache.keys().next().value);
        cache.set(cacheKey, themeObj);
        clearPending();
        if (onDone) onDone(themeObj);
      } catch (e) {
        clearPending();
      }
    };
    img.onerror = clearPending;
    img.src = imgUrl;
  }

  function getEffectiveTheme(stOverride) {
    const st = stOverride || getState();
    const baseTheme = THEMES[st.themeName] || THEMES[DEFAULT_THEME_KEY];
    if (!st.autoColor || !st.wpEnabled) return baseTheme;
    const cacheKey = (st.wpMode === 'video' && st.customVideo) ? st.customVideo : st.customWp;
    if (!cacheKey) return baseTheme;
    return (R.paletteCache instanceof Map && R.paletteCache.get(cacheKey)) || baseTheme;
  }

  function captureVideoFrame(videoEl, wpVideoUrl) {
    if (!videoEl || videoEl.readyState < 2 || !wpVideoUrl) return '';
    try {
      const w = 768;
      const h = Math.max(240, Math.round(w * ((videoEl.videoHeight || 1080) / Math.max(1, videoEl.videoWidth || 1920))));
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const gctx = c.getContext('2d');
      if (!gctx) {
        c.width = 0;
        c.height = 0;
        return '';
      }
      gctx.imageSmoothingEnabled = true;
      gctx.imageSmoothingQuality = 'high';
      gctx.drawImage(videoEl, 0, 0, w, h);
      const frameUrl = c.toDataURL('image/png');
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
    return !document.hidden && !window.__AGY_WP_OCCLUDED__ && !R.nonChat;
  }

  function syncVideoPlaybackState(vidOverride) {
    const vid = vidOverride || byId('agy-wp-video');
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

  function applyMediaSliderStyles(videoEl, imgEl, blurVeilEl, scrimEl, isVideoMode, mainTheme, overlayRgb, darknessAlpha, chatBlurPct) {
    const blurRatio = Math.max(0, Math.min(1, chatBlurPct / 100));
    const blurPx = Number((blurRatio * 16).toFixed(2));
    const blurScale = blurRatio > 0 ? Number((1 + blurRatio * 0.06).toFixed(4)) : 1;
    const frostAlpha = isVideoMode ? Number((blurRatio * (mainTheme.isLight ? 0.44 : 0.34)).toFixed(3)) : 0;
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
    if (isVideoMode) {
      if (blurVeilEl) blurVeilEl.style.opacity = '0';
      if (videoEl) {
        videoEl.style.transform = `scale(${blurScale}) translateZ(0)`;
        videoEl.style.filter = blurPx > 0 ? `blur(${blurPx}px)` : 'none';
      }
    } else {
      if (imgEl) {
        imgEl.style.transform = 'none';
        imgEl.style.filter = 'none';
      }
      if (blurVeilEl) blurVeilEl.style.opacity = String(blurRatio);
    }
  }

  function updateSlidersFast(patch = {}) {
    const prev = getState();
    const st = { ...prev };
    if (patch.brightness !== undefined) st.brightness = clampInt(patch.brightness, 0, 100, prev.brightness);
    if (patch.chatBlur !== undefined) st.chatBlur = clampInt(patch.chatBlur, 0, 100, prev.chatBlur);
    R.stateCache = st;
    if (st.brightness !== prev.brightness) lsSet(STORAGE_BRIGHTNESS, String(st.brightness));
    if (st.chatBlur !== prev.chatBlur) lsSet(STORAGE_CHAT_BLUR, String(st.chatBlur));
    persistConfig(st, true);
    if (!st.modEnabled) return;
    const mainTheme = getEffectiveTheme(st);
    const baseTheme = THEMES[st.themeName] || THEMES[DEFAULT_THEME_KEY];
    const isVideoMode = Boolean(st.wpMode === 'video' && (st.customVideo || baseTheme.wallpaperVideo));
    const hasCustomMedia = isVideoMode || Boolean(st.wpMode !== 'video' && (st.customWp || baseTheme.wallpaper));
    const darknessAlpha = Number(((100 - st.brightness) / 100).toFixed(3));
    const overlayRgb = mainTheme.overlayRgb || '8,10,18';
    const chatFrostAlpha = Number(((st.chatBlur / 100) * (mainTheme.isLight ? 0.44 : 0.34)).toFixed(3));
    const ms = getMetricsState();
    ms.darknessAlpha = darknessAlpha;
    ms.chatFrost = (!hasCustomMedia && chatFrostAlpha > 0) ? `rgba(${overlayRgb},${chatFrostAlpha})` : '';
    flushMetricsStyle();
    if (hasCustomMedia) {
      applyMediaSliderStyles(byId('agy-wp-video'), byId('agy-wp-img'), byId('agy-wp-blur-veil'), byId('agy-wp-scrim'), isVideoMode, mainTheme, overlayRgb, darknessAlpha, st.chatBlur);
    }
  }

  function syncMediaLayer(st, mainTheme, wpImageUrl, wpVideoUrl, isVideoMode, overlayRgb, darknessAlpha, chatBlurPct, deferMs = 0) {
    const chatBody = findChatBody();
    let layer = byId('agy-wp-bg');
    if (layer && (layer.tagName !== 'AGY-WP-BG' || (chatBody && layer.parentElement !== chatBody))) {
      releaseVideoDecoder(byId('agy-wp-video'));
      layer.remove();
      layer = null;
    }

    const hasMedia = Boolean(st.modEnabled && ((isVideoMode && wpVideoUrl) || (!isVideoMode && wpImageUrl)));
    if (!st.modEnabled || !chatBody || !hasMedia) {
      releaseVideoDecoder(byId('agy-wp-video'));
      if (layer) layer.remove();
      if (!st.modEnabled || !hasMedia) syncAmbientBlur(null);
      return;
    }

    const veilCss = 'position:absolute;inset:0;pointer-events:none;z-index:1;background-image:var(--agy-wp-ambient-bg,none);background-size:cover;background-position:center;background-repeat:no-repeat;opacity:0;transition:opacity .16s ease;';
    const fillCss = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:center;display:none;opacity:0;';
    if (!layer) {
      layer = document.createElement('agy-wp-bg');
      layer.id = 'agy-wp-bg';
      layer.style.cssText = 'display:block;position:absolute;inset:0;width:100%;height:100%;z-index:0;pointer-events:none;overflow:hidden;contain:strict;background:transparent;';
      layer.innerHTML = `<video id="agy-wp-video" muted loop playsinline preload="auto" disablepictureinpicture disableremoteplayback style="${fillCss}transition:opacity .28s ease;"></video><img id="agy-wp-img" alt="" style="${fillCss}transition:opacity .25s ease;" /><div id="agy-wp-blur-veil" style="${veilCss}"></div><div id="agy-wp-scrim" style="position:absolute;inset:0;pointer-events:none;z-index:2;transition:background-color .2s ease,opacity .25s ease;"></div>`;
      chatBody.insertBefore(layer, chatBody.firstChild);
    }

    const nonChat = syncNonChatState(chatBody);
    layer.classList.toggle('agy-wp-hidden', nonChat);
    layer.style.contain = 'strict';
    const videoEl = byId('agy-wp-video');
    const imgEl = byId('agy-wp-img');
    let blurVeilEl = byId('agy-wp-blur-veil');
    const scrimEl = byId('agy-wp-scrim');
    if (!blurVeilEl && scrimEl) {
      blurVeilEl = document.createElement('div');
      blurVeilEl.id = 'agy-wp-blur-veil';
      blurVeilEl.style.cssText = veilCss;
      layer.insertBefore(blurVeilEl, scrimEl);
    }
    applyMediaSliderStyles(videoEl, imgEl, blurVeilEl, scrimEl, isVideoMode, mainTheme, overlayRgb, darknessAlpha, chatBlurPct);

    if (isVideoMode && wpVideoUrl) {
      if (imgEl) { imgEl.style.display = 'none'; imgEl.style.opacity = '0'; }
      if (!videoEl) return;
      videoEl.removeAttribute('autoplay');
      videoEl.disablePictureInPicture = true;
      videoEl.disableRemotePlayback = true;
      videoEl.style.display = 'block';
      if (!videoEl.dataset.agyWpRecoveryBound) {
        videoEl.dataset.agyWpRecoveryBound = '1';
        const nudgePlay = () => {
          if (videoEl.dataset.agyWpPausedByIdle || videoEl.ended) return;
          setTimeout(() => {
            if (shouldPlayVideo() && !videoEl.dataset.agyWpPausedByIdle && videoEl.paused && videoEl.getAttribute('data-src')) {
              videoEl.play().catch(() => {});
            }
          }, 120);
        };
        videoEl.addEventListener('pause', nudgePlay);
        videoEl.addEventListener('stalled', nudgePlay);
      }
      setCors(videoEl, wpVideoUrl);

      const markReady = () => { videoEl.style.opacity = '1'; };
      if (videoEl.readyState >= 2) markReady();

      const bakeVideoAmbient = (delay = 0) => {
        const curSt = getState();
        if (!curSt.modEnabled || curSt.wpMode !== 'video') return;
        const curTheme = getEffectiveTheme(curSt);
        const frame = (window.__AGY_WP_VIDEO_FRAME_SRC__ === wpVideoUrl && window.__AGY_WP_VIDEO_FRAME__ && window.__AGY_WP_VIDEO_FRAME__.startsWith('data:image/png'))
          ? window.__AGY_WP_VIDEO_FRAME__
          : captureVideoFrame(videoEl, wpVideoUrl);
        if (frame) {
          syncAmbientBlur(frame, curTheme.sidebarBg || curTheme.headerBg || '', delay);
          if (curSt.autoColor && curSt.customVideo && !(R.paletteCache instanceof Map && R.paletteCache.has(curSt.customVideo))) {
            extractPaletteFromImage(frame, curSt.customVideo, () => {
              if (getState().autoColor && getState().modEnabled) applyConfig({}, { skipSave: true });
            });
          }
        }
      };

      if (videoEl.getAttribute('data-src') !== wpVideoUrl) {
        window.__AGY_WP_VIDEO_FRAME__ = '';
        window.__AGY_WP_VIDEO_FRAME_SRC__ = '';
        videoEl.style.opacity = '0';
        videoEl.setAttribute('data-src', wpVideoUrl);
        videoEl.onloadeddata = () => { markReady(); bakeVideoAmbient(0); };
        videoEl.onplaying = markReady;
        videoEl.onerror = () => { videoEl.style.opacity = '0'; };
        videoEl.src = wpVideoUrl;
        videoEl.load();
      } else if (videoEl.readyState >= 2) {
        bakeVideoAmbient(deferMs);
      }
      syncVideoPlaybackState(videoEl);
      return;
    }

    releaseVideoDecoder(videoEl);
    if (imgEl && wpImageUrl) {
      imgEl.style.display = 'block';
      setCors(imgEl, wpImageUrl);
      if (imgEl.getAttribute('data-src') !== wpImageUrl) {
        imgEl.style.opacity = '0';
        imgEl.setAttribute('data-src', wpImageUrl);
        imgEl.onload = () => { imgEl.style.opacity = '1'; };
        imgEl.src = wpImageUrl;
        if (imgEl.complete) imgEl.style.opacity = '1';
      } else {
        imgEl.style.opacity = '1';
      }
      syncAmbientBlur(wpImageUrl, mainTheme.sidebarBg || mainTheme.headerBg || '', deferMs);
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

    if (hasOverrides || !R.storageSynced) {
      R.storageSynced = true;
      for (const [k, sk] of [
        ['themeName', STORAGE_THEME], ['bubbleName', STORAGE_BUBBLE], ['inputStyle', STORAGE_INPUT],
        ['brightness', STORAGE_BRIGHTNESS], ['chatBlur', STORAGE_CHAT_BLUR], ['modEnabled', STORAGE_MOD_ENABLED], ['wpMode', STORAGE_WP_MODE]
      ]) {
        if (!hasOverrides || st[k] !== prev[k]) lsSet(sk, String(st[k]));
      }
      if (overrides.customWp !== undefined) lsSet(STORAGE_CUSTOM_WP, overrides.customWp);
      if (overrides.customVideo !== undefined) lsSet(STORAGE_CUSTOM_VIDEO, overrides.customVideo);
      if (overrides.savedImages !== undefined) lsSet(STORAGE_SAVED_IMAGES, JSON.stringify(st.savedImages));
      if (overrides.savedVideos !== undefined) lsSet(STORAGE_SAVED_VIDEOS, JSON.stringify(st.savedVideos));
      if (overrides.lang === 'vi' || overrides.lang === 'en') lsSet(STORAGE_LANG, overrides.lang);
      if (overrides.autoColor !== undefined) lsSet(STORAGE_AUTO_COLOR, String(Boolean(st.autoColor)));
    }
    R.stateCache = st;

    if (!opts.skipSave) persistConfig(st, Boolean(opts.debounceSave));

    const baseTheme = THEMES[st.themeName] || THEMES[DEFAULT_THEME_KEY];
    const wpUrl = toShortBlobUrl(resolveMediaUrl(st.customWp || baseTheme.wallpaper || ''));
    const wpVideoUrl = resolveMediaUrl(st.customVideo || baseTheme.wallpaperVideo || '');
    const isVideoMode = Boolean(st.modEnabled && st.wpMode === 'video' && wpVideoUrl);

    if (st.autoColor && st.modEnabled && !isVideoMode && st.customWp && wpUrl && !(R.paletteCache instanceof Map && R.paletteCache.has(st.customWp))) {
      extractPaletteFromImage(wpUrl, st.customWp, () => {
        if (getState().autoColor && getState().modEnabled) applyConfig({}, { skipSave: true });
      });
    }

    const mainTheme = getEffectiveTheme(st);
    const bubbleTheme = st.autoColor ? mainTheme : (THEMES[st.bubbleName] || mainTheme);

    let styleEl = byId('agy-wp-style');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'agy-wp-style';
      (document.head || document.documentElement).appendChild(styleEl);
    }

    const I = '!important';
    const S = '.agy-shell';
    const bgCov = `background-size:cover${I};background-position:center${I};background-repeat:no-repeat${I}`;
    const modalBg = mainTheme.modalBg || 'rgba(11,15,25,.96)';
    const sidebarHoverBg = mainTheme.sidebarHoverBg || 'rgba(255,255,255,.08)';
    const mb = '#agy-wp-modal-backdrop';
    const md = '#agy-wp-modal-dialog';
    const sharedStudioAndBtnCss = `
${md}{background:${modalBg}${I};border-color:${mainTheme.borderColor}${I};box-shadow:0 24px 64px rgba(0,0,0,.88),0 0 28px ${mainTheme.glow}${I}}
#agy-wp-modal-header{background:${mainTheme.modalHeaderBg || 'rgba(17,23,38,.9)'}${I}}
#agy-wp-sidebar-btn{transition:background-color .16s ease,color .16s ease,transform .16s ease${I}}
#agy-wp-sidebar-btn:hover{background:${sidebarHoverBg}${I}}
#agy-wp-sidebar-btn:active{transform:scale(.98)}
#agy-wp-sidebar-btn svg{color:${st.modEnabled ? mainTheme.primary : 'currentColor'}${I};opacity:${st.modEnabled ? '1' : '.55'};transition:transform .2s cubic-bezier(.16,1,.3,1),opacity .16s ease}
#agy-wp-sidebar-btn:hover svg{transform:scale(1.1)}
@keyframes agyWpBackdropIn{from{opacity:0}to{opacity:1}}
@keyframes agyWpDialogIn{from{opacity:0;transform:translateY(14px) scale(.97)}to{opacity:1;transform:translateY(0) scale(1)}}
${mb}{opacity:0;transition:opacity .18s ease}
${mb}.agy-wp-open{opacity:1;animation:agyWpBackdropIn .18s ease-out both}
${mb}.agy-wp-closing{opacity:0;pointer-events:none}
${mb} ${md}{transform:translateY(12px) scale(.97);opacity:0;transition:transform .22s cubic-bezier(.16,1,.3,1),opacity .18s ease,border-color .2s ease,box-shadow .2s ease}
${mb}.agy-wp-open ${md}{transform:translateY(0) scale(1);opacity:1;animation:agyWpDialogIn .22s cubic-bezier(.16,1,.3,1) both}
${mb}.agy-wp-closing ${md}{transform:translateY(8px) scale(.98);opacity:0}
.agy-wp-card-anim{transition:transform .18s cubic-bezier(.16,1,.3,1),border-color .18s ease,box-shadow .18s ease,background-color .18s ease${I}}
.agy-wp-card-anim:hover{transform:translateY(-2px);border-color:${mainTheme.primary}${I};box-shadow:0 8px 22px rgba(0,0,0,.36),0 0 14px ${mainTheme.glow}}
.agy-wp-card-anim:active{transform:translateY(0) scale(.985)}
.agy-wp-btn-anim{transition:background-color .15s ease,border-color .15s ease,color .15s ease,transform .14s ease${I}}
.agy-wp-btn-anim:hover{background:rgba(255,255,255,.14)${I}}
.agy-wp-btn-anim:active{transform:scale(.96)}
@media (prefers-reduced-motion:reduce){${mb},${mb} ${md},.agy-wp-card-anim,.agy-wp-btn-anim,#agy-wp-sidebar-btn{animation:none${I};transition:none${I}}}`;

    if (!st.modEnabled) {
      syncAmbientBlur(null);
      releaseVideoDecoder(byId('agy-wp-video'));
      const oldBg = byId('agy-wp-bg');
      if (oldBg) oldBg.remove();
      clearDataAttrs(['agy-wp-resp', 'agy-wp-settled', 'agy-wp-status-card', 'agy-wp-non-chat']);
      R.nonChat = false;
      R.hasStatusCard = false;
      Object.assign(getMetricsState(), { ambientBg: '', holeClip: '', darknessAlpha: 0, chatFrost: '', shellBg: '' });
      flushMetricsStyle();
      const offCss = compactCss(sharedStudioAndBtnCss);
      if (R.styleCss !== offCss) { R.styleCss = offCss; styleEl.textContent = offCss; }
      R.tboKey = '';
      syncTitleBarOverlay(st);
      clearTitleBarTimers();
      return;
    }

    const darknessAlpha = Number(((100 - st.brightness) / 100).toFixed(3));
    const chatFrostAlpha = Number(((st.chatBlur / 100) * (mainTheme.isLight ? 0.44 : 0.34)).toFixed(3));
    const overlayRgb = mainTheme.overlayRgb || '8,10,18';
    const isLight = Boolean(mainTheme.isLight);
    const l = isLight;
    const hasCustomMedia = Boolean((isVideoMode && wpVideoUrl) || (!isVideoMode && wpUrl));
    const fallbackPureBg = mainTheme.pureBg || `radial-gradient(circle at 75% 30%,${mainTheme.glow} 0%,transparent 60%),linear-gradient(160deg,rgba(${overlayRgb},.96) 0%,#070910 100%)`;
    const msLive = getMetricsState();
    msLive.darknessAlpha = darknessAlpha;
    msLive.chatFrost = (!hasCustomMedia && chatFrostAlpha > 0) ? `rgba(${overlayRgb},${chatFrostAlpha})` : '';
    msLive.shellBg = !hasCustomMedia ? fallbackPureBg : '';
    flushMetricsStyle();

    const ptGuard = ':not([data-agy-management-page]):not([data-agy-powertools-root]):not([data-agy-wp-non-chat="1"])';
    const mc = `${S} [data-main-content-body="true"]${ptGuard}`;
    const trans = `background:transparent${I};background-color:transparent${I};background-image:none${I};`;
    const hSel = `body[data-has-browser-hole="true"] ${S}[data-agy-wp-hole-active="1"]`;
    const nh = ':not([data-has-browser-hole="true"])';
    const lightTokens = '--foreground:#0f172a;--color-foreground:#0f172a;--secondary-foreground:#334155;--color-secondary-foreground:#334155;--muted-foreground:#64748b;--color-muted-foreground:#64748b;--secondary:rgba(15,23,42,.08);--color-secondary:rgba(15,23,42,.08);--border:rgba(15,23,42,.13);--color-border:rgba(15,23,42,.13);';
    const sidebarBg = mainTheme.sidebarBg || 'rgba(10,14,24,.34)';
    const chromeDarkOverlay = `background-image:var(--agy-wp-chrome-dark,none)${I};`;
    const cardEdge = mainTheme.aiCardBorder || (l ? 'rgba(15,23,42,.15)' : 'rgba(255,255,255,.14)');
    const wpCss = `
${S}{position:relative${I};isolation:isolate${I};background-image:${fallbackPureBg}${I};${bgCov};image-rendering:auto${I}}
${S} .agy-inset-shell{--card-edge:${cardEdge}${I}}
.agy-sheet${ptGuard},.agy-inset-shell${ptGuard},.browser-hole-opaque${ptGuard},[data-side-panel-body="true"]${ptGuard},[class*="--shell-canvas"]${ptGuard},${S} div.absolute.bottom-0.pointer-events-none,${S} [class*="z-50"] .pointer-events-none.right-full,${S} .bg-background${ptGuard}:not([data-selected="true"]):not([data-testid="new-conversation-button"]):not(.settings-modal-container):not(.settings-modal-container *):not(#agy-wp-modal-backdrop *):not([data-agy-management-page] *):not([data-agy-powertools-root] *):not([data-agy-wp-non-chat="1"] *){${trans}}
body:not([data-has-browser-hole="true"]) ${S} .agy-inset-shell${ptGuard}{background-color:${sidebarBg}${I};${chromeDarkOverlay}backdrop-filter:none${I}}
${S} [data-main-content-body="true"][data-agy-wp-non-chat="1"]{background-color:var(--background,#0d0d0f)${I};background-image:none${I}}
${mc}{position:relative${I};overflow:hidden${I};background:var(--agy-wp-chat-frost,transparent)${I};${hasCustomMedia ? `background-image:none${I};` : `background-image:${fallbackPureBg}${I};${bgCov};`}backdrop-filter:none${I};transition:background-color .2s ease${I}}
${mc} > :not(#agy-wp-bg){position:relative;z-index:1}
#agy-wp-bg{display:block${I};position:absolute${I};inset:0${I};width:100%${I};height:100%${I};border-radius:inherit${I};z-index:0${I};pointer-events:none${I};overflow:hidden${I};contain:strict${I};margin:0${I};padding:0${I}}
#agy-wp-bg.agy-wp-hidden{display:none${I}}
${hSel}::before{content:"";position:absolute;inset:0;z-index:-1;pointer-events:none;background-image:var(--agy-wp-chrome-dark,none),var(--agy-wp-ambient-bg,${fallbackPureBg});background-size:cover;background-position:center;background-repeat:no-repeat;clip-path:var(--agy-wp-hole-clip,none);will-change:transform}
${hSel} > ${nh}:not([data-browser-hole]:not([data-browser-hole="false"])):not(.settings-modal-container),${hSel} .agy-sheet${nh},${hSel} .browser-hole-opaque${nh},${hSel} [data-pane-id]${nh},${hSel} [data-tiling-pane]${nh},${hSel} [data-main-content-header]${nh},${hSel} [data-side-panel-strip]${nh}{${trans}}
${hSel} [data-main-content-body]${nh},${hSel} [data-side-panel-body]${nh}{box-shadow:none${I}}
${hSel} [data-split-sash]{background:rgba(56,189,248,.14)${I};background-image:none${I}}`;

    const isLiquidGlass = st.inputStyle === 'liquid_glass';
    const isDefaultInput = st.inputStyle === 'default';
    const inputCardBg = isLiquidGlass
      ? (l ? 'linear-gradient(180deg,rgba(255,255,255,.72),rgba(248,250,255,.56) 52%,rgba(240,246,255,.64))' : 'linear-gradient(180deg,rgba(255,255,255,.18),rgba(255,255,255,.06) 42%,rgba(12,16,28,.30))')
      : isDefaultInput ? (l ? 'rgba(255,255,255,.9)' : 'rgba(18,20,26,.9)')
      : (bubbleTheme.inputGlassBg || 'rgba(14,18,30,.58)');
    const inputOuterBorder = isLiquidGlass
      ? (l ? 'linear-gradient(155deg,rgba(255,255,255,.92),rgba(148,163,184,.34) 45%,rgba(255,255,255,.78))' : 'linear-gradient(155deg,rgba(255,255,255,.56),rgba(255,255,255,.16) 38%,rgba(255,255,255,.10) 66%,rgba(255,255,255,.38))')
      : isDefaultInput ? (l ? 'rgba(15,23,42,.14)' : 'rgba(255,255,255,.12)') : bubbleTheme.frameBg;
    const inputOuterShadow = isLiquidGlass
      ? (l ? '0 10px 30px rgba(15,23,42,.12),0 0 0 .5px rgba(15,23,42,.10)' : '0 12px 34px rgba(0,0,0,.34),0 0 0 .5px rgba(255,255,255,.14)')
      : isDefaultInput ? '0 4px 16px rgba(0,0,0,.26)' : `0 6px 24px rgba(0,0,0,.42),0 0 14px ${bubbleTheme.glow}`;
    const inputInnerShadow = isLiquidGlass
      ? (l ? 'inset 0 1px 1px rgba(255,255,255,.85),inset 0 -1px 1px rgba(15,23,42,.08)' : 'inset 0 1px 1px rgba(255,255,255,.34),inset 0 -1px 1px rgba(255,255,255,.10),inset 0 14px 22px -16px rgba(255,255,255,.22)')
      : 'none';
    const inputInnerBorder = 'none';
    const sidebarActiveBg = mainTheme.sidebarActiveBg || (l ? 'rgba(37,99,235,.16)' : 'rgba(167,139,250,.22)');
    const btnBg = mainTheme.btnBg || 'rgba(24,32,54,.6)';
    const uiInk = mainTheme.uiTextColor || (l ? '#0f172a' : 'rgba(248,250,252,.96)');
    const uiMutedInk = mainTheme.uiMutedColor || (l ? '#334155' : 'rgba(241,245,249,.88)');
    const uiShadow = l ? 'none' : '0 1px 4px rgba(0,0,0,.92),0 0 8px rgba(0,0,0,.68)';
    const pillBg = mainTheme.pillBg || (l ? 'rgba(255,255,255,.82)' : 'rgba(6,11,24,.78)');
    const pillHoverBg = mainTheme.pillHoverBg || (l ? 'rgba(255,255,255,.96)' : 'rgba(10,18,38,.92)');
    const pillText = mainTheme.pillTextColor || (l ? '#0f172a' : '#f8fafc');
    const pillBorder = mainTheme.pillBorder || (l ? 'rgba(15,23,42,.16)' : 'rgba(255,255,255,.16)');
    const preCodeBg = `rgba(${overlayRgb},${l ? '.72' : '.56'})`;

    const sb = `${S} .bg-sidebar`;
    const sidebarEnhanceCss = (!l && mainTheme.sidebarEnhanceText)
      ? `${sb} a,${sb} span,${sb} button{text-shadow:0 1px 3px rgba(0,0,0,.88)}`
      : '';

    const ar = `${S} [data-testid="agent-response"]`;
    const ct = `${S} [data-testid="cascade-system-message-toolbar"]`;
    const uf = `${S} [data-testid="user-message"] [data-testid="user-input-step"] > div.flex.flex-row.items-center.justify-end`;
    const acBdr = mainTheme.aiCardBorder || (l ? 'rgba(15,23,42,.12)' : 'rgba(255,255,255,.1)');
    const acShd = l ? '0 4px 14px rgba(15,23,42,.08)' : '0 4px 14px rgba(0,0,0,.28)';
    const tsP = (p) => `${ar} .md-table-scroll${p},${ar} .agy-wp-table-scroll-wrap${p}`;
    const cardBase = `background:${mainTheme.aiCardBg}${I};${l ? `color:${uiInk}${I};` : ''}backdrop-filter:none${I};border:1px solid ${acBdr}${I};border-radius:14px${I};box-shadow:${acShd}${I};box-sizing:border-box${I};`;
    const aiCardCss = mainTheme.aiCardBg ? `
${ar}{${cardBase}padding:12px 16px${I};overflow:hidden${I}}
${ar}[data-agy-wp-resp="empty"]{background:transparent${I};border-color:transparent${I};border-width:0${I};box-shadow:none${I};padding:0${I}}
${S} [data-agy-wp-status-card="1"]{display:block${I};width:100%${I};max-width:100%${I};${cardBase}padding:10px 16px${I};margin-top:4px${I}}
${ct}{padding-inline:0${I}}
${ct} > div,${uf}{width:fit-content${I};max-width:100%${I};background:${l ? 'rgba(255,255,255,.78)' : `rgba(${overlayRgb},.62)`}${I};border:1px solid ${l ? 'rgba(15,23,42,.12)' : 'rgba(255,255,255,.12)'}${I};border-radius:10px${I};box-shadow:${l ? '0 2px 10px rgba(15,23,42,.08)' : '0 2px 10px rgba(0,0,0,.26)'}${I}}
${ct} > div{margin:6px 0 0${I};padding:3px 10px${I}}
${uf}{margin-top:2px${I};padding:2px 8px${I}}
${ct} .text-muted-foreground,${ct} button,${ct} span,${uf} .text-muted-foreground,${uf} button,${uf} span{color:${uiMutedInk}${I};text-shadow:${l ? 'none' : '0 1px 2px rgba(0,0,0,.7)'}}
${ct} button:hover,${uf} button:hover{color:${uiInk}${I}}
${ar} .md-table-bleed,${ar} .md-table-host{width:100%${I};min-width:0${I};max-width:100%${I};margin:0${I};left:auto${I};right:auto${I};transform:none${I};box-sizing:border-box${I}}
${tsP('')}{display:block${I};width:100%${I};min-width:0${I};max-width:100%${I};overflow-x:auto${I};overflow-y:hidden${I};padding:0 0 2px${I};box-sizing:border-box${I};scrollbar-width:auto${I};scrollbar-color:auto${I}}
${ar} .md-table-frame{width:fit-content${I};min-width:100%${I};max-width:none${I};margin:0${I};transform:none${I};box-sizing:border-box${I}}
${tsP('::-webkit-scrollbar')}{height:8px${I};display:block${I}}
${tsP('::-webkit-scrollbar-track')}{background:${l ? 'rgba(15,23,42,.06)' : 'rgba(255,255,255,.06)'}${I};border-radius:9999px${I}}
${tsP('::-webkit-scrollbar-thumb')}{background:${l ? 'rgba(15,23,42,.34)' : 'rgba(148,163,184,.48)'}${I};border-radius:9999px${I}}
${tsP('::-webkit-scrollbar-thumb:hover')}{background:${l ? 'rgba(15,23,42,.54)' : 'rgba(148,163,184,.72)'}${I}}
${ar} table{width:100%${I};min-width:100%${I};max-width:none${I};margin:0${I};table-layout:auto${I};box-sizing:border-box${I}}
${ar} th,${ar} td{max-width:none${I};white-space:normal${I};word-break:normal${I};overflow-wrap:break-word${I};padding:8px 12px${I}}
${ar} td .inline-pill-wrap,${ar} th .inline-pill-wrap{min-width:0${I}}
${l ? `${ar} p,${ar} li,${ar} span,${ar} code,${ar} h1,${ar} h2,${ar} h3,${ar} h4,${ar} strong,${ar} td,${ar} th{color:${uiInk}}` : ''}
${mc} h1,${mc} h2{text-shadow:${l ? 'none' : '0 2px 10px rgba(0,0,0,.85)'}}` : '';

    syncMediaLayer(st, mainTheme, wpUrl, wpVideoUrl, isVideoMode, overlayRgb, darknessAlpha, st.chatBlur, opts.debounceSave ? 50 : 0);
    if (typeof hookShellMetrics === 'function') hookShellMetrics(true);

    const spb = `${S} [data-side-panel-body="true"]${ptGuard}`;
    const sp = `body:not([data-has-browser-hole="true"]) ${spb}:not([data-has-browser-hole="true"]):not([data-agy-wp-has-hole="1"])`;
    const spBdr = mainTheme.aiCardBorder || (l ? 'rgba(15,23,42,.14)' : 'rgba(255,255,255,.14)');
    const sidePanelCss = `
${sp}{background:${mainTheme.aiCardBg || `rgba(${overlayRgb},.72)`}${I};${l ? `color:${uiInk}${I};` : ''}backdrop-filter:none${I};border-left:1px solid ${spBdr}${I};box-shadow:inset 0 1px 0 rgba(255,255,255,.04)${I}}
${sp} pre{background:${preCodeBg}${I};border:1px solid ${spBdr}${I};border-radius:10px${I}}
${spb} h1,${spb} h2,${spb} h3,${spb} h4{${l ? `color:${uiInk}${I};` : ''}text-shadow:${l ? 'none' : '0 1px 6px rgba(0,0,0,.85)'}}`;

    const tb = `${S} [class*="@container/titlebar"]`;
    const tbBar = `${tb} [data-testid="pane-titlebar-toolbar"]`;
    const headerCss = `
${S} [data-main-content-header],${tb}{background-color:${mainTheme.headerBg || 'rgba(10,14,24,.28)'}${I};${chromeDarkOverlay}backdrop-filter:none${I};border-bottom:1px solid ${mainTheme.headerBorder || 'rgba(167,139,250,.12)'}${I}}
body:not([data-has-browser-hole="true"]) ${S} .agy-sheet[data-sheet-inset="true"] [data-main-content-header],body:not([data-has-browser-hole="true"]) ${S} .agy-sheet[data-sheet-inset="true"] [class*="@container/titlebar"]{${trans}border-bottom:none${I}}
${!l ? `${tb} [data-testid="breadcrumb-segment"],${tbBar} button,${tbBar} span{text-shadow:${uiShadow}}` : ''}
${tbBar} button.border{background:${l ? 'rgba(255,255,255,.56)' : 'rgba(6,11,24,.36)'}${I};border-color:${pillBorder}${I}}`;

    const menuGrad = l ? 'rgba(255,255,255,.78),rgba(255,255,255,.78)' : `rgba(${overlayRgb},.76),rgba(${overlayRgb},.76)`;
    const sidebarOuterCss = `
${S} aside,${S} [data-sidebar="true"],${sb}:not(.surface-opaque){background-color:${sidebarBg}${I};${chromeDarkOverlay}backdrop-filter:none${I}}
body:not([data-has-browser-hole="true"]) ${S} .agy-inset-shell aside,body:not([data-has-browser-hole="true"]) ${S} .agy-inset-shell [data-sidebar="true"],body:not([data-has-browser-hole="true"]) ${S} .agy-inset-shell .bg-sidebar:not(.surface-opaque){${trans}}
${S} [data-testid="title-menu-bar"] .surface-opaque,${S} .surface-opaque.bg-sidebar,${S} [role="menu"].surface-opaque,${S} [role="listbox"].surface-opaque{background-color:${l ? 'rgba(255,255,255,.92)' : `rgba(${overlayRgb},.9)`}${I};background-image:linear-gradient(${menuGrad}),var(--agy-wp-ambient-bg,none)${I};background-attachment:fixed${I};${bgCov};border-color:${mainTheme.borderColor || (l ? 'rgba(15,23,42,.14)' : 'rgba(255,255,255,.16)')}${I};box-shadow:0 12px 32px rgba(0,0,0,.48)${I}}`;

    const sr = `body[data-agy-theme] ${S} .agy-sidebar-row`;
    const ch = `body[data-agy-theme] ${S} [data-testid="conversation-row-history"] .agy-row-actions`;
    const bt = '.surface-composer > :not(.surface-composer-card) [data-testid="input-box-bottom-toolbar"]';
    const sc = '.surface-composer-card';
    const sa = `${sb} .agy-sidebar-row[data-selected="true"],${sb} [data-testid="conversation-row-sidebar"][data-selected="true"]`;
    const ubP = 'html[data-agy-user-bubble]';
    const ubS = `${S} [data-testid="user-input-step"]`;
    const ubM = '[data-testid="user-message-bubble"]';
    const ubBg = l ? 'rgba(219,234,254,.74)' : 'rgba(25,38,64,.68)';
    const ubInk = l ? '#0f172a' : '#f8fafc';
    const lb = '.surface-composer [role="listbox"]';
    const ol = '.agy-overlay';
    const ov = '[data-testid="overview-panel-host-sibling"]';
    const glassPopBg = l ? 'rgba(255,255,255,.96)' : `rgba(${overlayRgb},.96)`;
    const pillS = (sfx) => [
      `.surface-composer [data-testid="project-selector-trigger"]${sfx}`,
      `.surface-composer [data-testid="branch-pill-trigger"]${sfx}`,
      `.surface-composer [aria-label="Select Environment"]${sfx}`,
      `${bt} button${sfx}`,
      `${bt} [role="button"]${sfx}`
    ].join(',');
    const nextStyleCss = compactCss(`
${wpCss}${sidebarOuterCss}
${sb} .bg-sidebar,${S} [data-sidebar="true"] .bg-sidebar,${sb} [class*="group/headerbtn"],${sb} [class*="group/section-header"]{background:transparent${I};backdrop-filter:none${I}}
${sb} .agy-wp-scrolled > .w-full.relative > .bg-sidebar[style*="position: sticky"]{opacity:0${I};pointer-events:none${I};transition:opacity .14s ease${I}}
${sb} [class*="group/header"]:not([class*="group/headerbtn"]){border-radius:7px${I}}
${sb} [class*="group/header"]:not([class*="group/headerbtn"]):hover,${sb} a:hover,body[data-agy-theme] ${sb} .agy-sidebar-row:hover{background:${sidebarHoverBg}${I}}
${sa}{background:${sidebarActiveBg}${I};border:1px solid ${mainTheme.borderColor || (l ? 'rgba(37,99,235,.34)' : 'rgba(167,139,250,.36)')}${I};box-shadow:0 2px 8px ${l ? 'rgba(15,23,42,.08)' : 'rgba(0,0,0,.24)'}${I}}
${sb} [data-testid="new-conversation-button"]{background:${l ? 'rgba(255,255,255,.58)' : 'rgba(255,255,255,.08)'}${I};box-shadow:${l ? 'inset 0 1px 0 rgba(255,255,255,.85),inset 0 0 0 1px rgba(15,23,42,.14),0 2px 6px rgba(15,23,42,.06)' : 'inset 0 1px 0 rgba(255,255,255,.14),inset 0 0 0 1px rgba(255,255,255,.16),0 2px 6px rgba(0,0,0,.24)'}${I}}
${sb} [data-testid="new-conversation-button"]:hover{background:${l ? 'rgba(255,255,255,.78)' : 'rgba(255,255,255,.14)'}${I}}
${sb} [class*="group/headerbtn"],${sb} [class*="group/headerbtn"]:hover,${sb} [class*="group/headerbtn"] button{background:transparent${I};border-radius:7px${I}}
${sb} .agy-sidebar-row > a:hover{background:transparent${I}}
${sr} .agy-row-actions,${sr} .agy-row-actions:not([data-flow-actions="true"])::before,${sr} .agy-row-shortcut-badge,${sr} .agy-row-shortcut-badge::before,${ch},${ch}:not([data-flow-actions="true"])::before,${ch}::before{${trans}box-shadow:none${I}}
${S} .agy-sidebar-row:hover > .pointer-events-none.grow{padding-right:36px}
${sidebarEnhanceCss}${aiCardCss}${sidePanelCss}${headerCss}
${S} [class*="group/terminal-card"] [style*="linear-gradient"]{${trans}}
${S} [class*="group/terminal-card"] [style*="linear-gradient"] button{background:${l ? 'rgba(255,255,255,.84)' : 'rgba(15,23,42,.62)'}${I};color:${l ? '#334155' : '#e2e8f0'}${I};border-radius:6px${I}}
.agy-button-custom.border.border-border{background:${btnBg}${I};border-color:${mainTheme.borderColor}${I};box-shadow:0 2px 12px rgba(0,0,0,.25)${I}}
${ubP} body[data-agy-theme] ${ubS} .agy-user-bubble-frame,${ubP} ${ubS} .agy-user-bubble-frame,body[data-agy-theme] ${S} .agy-user-bubble-frame,${S} .agy-user-bubble-frame{${trans}border:none${I};border-radius:14px${I};box-shadow:none${I};position:relative${I};overflow:visible${I};padding:0${I}}
${ubP} body[data-agy-theme] ${ubS} ${ubM},${ubP} ${ubS} ${ubM},body[data-agy-theme] ${S} .agy-user-bubble,${S} ${ubM},${S} .agy-user-bubble{background:${ubBg}${I};background-color:${ubBg}${I};background-image:none${I};backdrop-filter:none${I};border:1px solid ${l ? 'rgba(59,130,246,.28)' : 'rgba(96,165,250,.34)'}${I};border-radius:14px${I};padding:8px 16px${I};color:${ubInk}${I};box-shadow:${acShd}${I};overflow:visible${I};font-weight:450${I}}
${ubP}[data-agy-bubble-fg] body[data-agy-theme] ${ubS} ${ubM},${ubP}[data-agy-bubble-fg] body[data-agy-theme] ${ubS} ${ubM} *,body[data-agy-theme] ${S} .agy-user-bubble *,${S} ${ubM} *{color:${ubInk}${I}}
.surface-composer{background:${inputOuterBorder}${I};border-radius:${isLiquidGlass ? '20px' : '16px'}${I};padding:1px${I};box-shadow:${inputOuterShadow}${I};position:relative${I}}
${sc}{background:${inputCardBg}${I};backdrop-filter:none${I};border-radius:${isLiquidGlass ? '19px' : '15px'}${I};border:${inputInnerBorder}${I};box-shadow:${inputInnerShadow}${I};${l ? `${lightTokens}--muted-foreground:#334155;--color-muted-foreground:#334155;--success:#15803d;--warning:#b45309;color:#0f172a${I};caret-color:#0f172a${I};` : `--foreground:#ffffff;--color-foreground:#ffffff;--secondary-foreground:#f8fafc;--color-secondary-foreground:#f8fafc;--muted-foreground:rgba(241,245,249,.9);--color-muted-foreground:rgba(241,245,249,.9);color:#ffffff${I};caret-color:#ffffff${I};`}}
${ol},${ov}{background:${glassPopBg}${I};border-color:${mainTheme.aiCardBorder || mainTheme.borderColor || (l ? 'rgba(15,23,42,.14)' : 'rgba(255,255,255,.14)')}${I};backdrop-filter:none${I};box-shadow:${acShd}${I}}
${l ? `${S} aside,${S} [data-sidebar="true"],${sb},${S} [data-testid="title-menu-bar"],${S} [data-main-content-header],${tb},${S} .agy-inset-shell > .absolute.left-0.top-0,${S} [data-testid="toggle-aux-sidebar"],${ar},${S} [data-agy-wp-status-card="1"],${ct},${spb}{${lightTokens}color:#0f172a}${sc} [contenteditable],${sc} textarea,${sc} input{color:#0f172a${I};caret-color:#0f172a${I};text-shadow:0 1px 2px rgba(255,255,255,.72)}${sc} p.pointer-events-none{color:#334155${I};opacity:.92${I};text-shadow:0 1px 2px rgba(255,255,255,.78)}${sc} button:not(.bg-foreground),${sc} .agy-composer-label{text-shadow:0 1px 2px rgba(255,255,255,.75)}.surface-composer ${sc} .bg-foreground{background-color:#0f172a${I};color:#f8fafc${I}}.surface-composer ${sc} .bg-foreground button,.surface-composer ${sc} .bg-foreground svg{color:#f8fafc${I}}${sc} .opacity-50{opacity:.72${I}}${lb},${ol},${ov},[role="tooltip"]{${lightTokens}--card:${glassPopBg};--popover:${glassPopBg};--muted:rgba(15,23,42,.08);--accent:rgba(15,23,42,.09);color:#0f172a${I}}${lb},[role="tooltip"]{background:rgba(255,255,255,.94)${I};border-color:rgba(15,23,42,.14)${I};box-shadow:0 12px 32px rgba(15,23,42,.14)${I}}${lb} [role="option"][aria-selected="true"],${ol} [role="menuitem"][data-highlighted],${ol} [role="menuitem"]:hover,${ov} button:hover{background:rgba(15,23,42,.09)${I}}` : `${sc} [contenteditable],${sc} textarea,${sc} input{color:#ffffff${I};caret-color:#ffffff${I};text-shadow:0 1px 3px rgba(0,0,0,.85),0 0 6px rgba(0,0,0,.45)}${sc} p.pointer-events-none{color:rgba(248,250,252,.88)${I};opacity:1${I};text-shadow:0 1px 3px rgba(0,0,0,.88),0 0 6px rgba(0,0,0,.5)}${sc} button:not(.bg-foreground),${sc} .agy-composer-label{text-shadow:0 1px 3px rgba(0,0,0,.88),0 0 6px rgba(0,0,0,.48)}${sc} button:not(.bg-foreground) svg{filter:drop-shadow(0 1px 2px rgba(0,0,0,.78))}`}
${pillS('')}{background:${pillBg}${I};color:${pillText}${I};border:1px solid ${pillBorder}${I};border-radius:9999px${I};font-weight:500${I};box-shadow:0 1px 6px rgba(0,0,0,.22)${I};margin:1px 2px${I};transition:background-color .15s ease,border-color .15s ease${I}}
${pillS(':hover')}{background:${pillHoverBg}${I};border-color:${mainTheme.borderColor}${I};color:${pillText}${I}}
${pillS(' *')}{color:${pillText}${I}}
${sharedStudioAndBtnCss}`);

    if (R.styleCss !== nextStyleCss) { R.styleCss = nextStyleCss; styleEl.textContent = nextStyleCss; }
    const tboKey = `${st.wpEnabled ? 1 : 0}:${l ? 1 : 0}`;
    if (R.tboKey !== tboKey) { R.tboKey = tboKey; scheduleTitleBarSync(st); }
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
    if (Array.isArray(R.tboTimers)) R.tboTimers.forEach((id) => clearTimeout(id));
    R.tboTimers = [];
  }

  function scheduleTitleBarSync(stOverride) {
    clearTitleBarTimers();
    const st = stOverride || getState();
    syncTitleBarOverlay(st);
    [300, 900, 2000, 4000, 7000].forEach((ms) => {
      R.tboTimers.push(setTimeout(() => syncTitleBarOverlay(), ms));
    });
  }

  function clearDataAttrs(attrs) {
    attrs.forEach((a) => {
      const k = a.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      qsa(`[data-${a}]`).forEach((el) => delete el.dataset[k]);
    });
  }

  function stopTimersAndObservers() {
    clearTitleBarTimers();
    for (const k of ['saveTimer', 'blurTimer', 'tickTimer']) {
      if (R[k]) { clearTimeout(R[k]); R[k] = 0; }
    }
    if (R.tickRaf) { cancelAnimationFrame(R.tickRaf); R.tickRaf = 0; }
    for (const k of ['shellRo', 'observer']) {
      if (R[k]) { try { R[k].disconnect(); } catch (e) {} R[k] = null; }
    }
    R.observerTarget = null;
    if (R.ac) { try { R.ac.abort(); } catch (e) {} }
    if (window.__AGY_WP_MODAL_AC__) { try { window.__AGY_WP_MODAL_AC__.abort(); } catch (e) {} window.__AGY_WP_MODAL_AC__ = null; }
    // Clean any legacy globals from an earlier pre-R runtime during hot-reload
    for (const k of ['__AGY_WP_OBSERVER__', '__AGY_WP_SHELL_RO__']) {
      if (window[k]) { try { window[k].disconnect(); } catch (e) {} window[k] = null; }
    }
    if (window.__AGY_WP_AC__) { try { window.__AGY_WP_AC__.abort(); } catch (e) {} window.__AGY_WP_AC__ = null; }
  }

  function cleanupWallpaper() {
    stopTimersAndObservers();
    revokeAllBlobs();
    invalidateStateCache();
    Object.assign(R, {
      holeEl: null, lastHoleAttr: '', metrics: null, metricsCss: '', styleCss: '',
      tboKey: '', storageSynced: false, nonChat: false, hasStatusCard: false
    });
    qsa('.agy-wp-table-scroll-wrap').forEach((el) => el.classList.remove('agy-wp-table-scroll-wrap'));
    clearDataAttrs(['agy-wp-tbl-wrapped', 'agy-wp-has-hole', 'agy-wp-resp', 'agy-wp-settled', 'agy-wp-status-card', 'agy-wp-non-chat']);
    releaseVideoDecoder(byId('agy-wp-video'));
    ['agy-wp-bg', 'agy-wp-style', 'agy-wp-metrics', 'agy-wp-sidebar-btn', 'agy-wp-modal-backdrop'].forEach((id) => {
      const el = byId(id);
      if (el) el.remove();
    });
    const shell = findActiveShell();
    if (shell) {
      delete shell.dataset.agyWpHoleActive;
      shell.style.removeProperty('--agy-wp-hole-clip');
    }
    if (window.electronNative && typeof window.electronNative.setTitleBarOverlay === 'function') {
      try { window.electronNative.setTitleBarOverlay({ color: '#111114', symbolColor: '#f8fafc' }); } catch (e) {}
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
    const moreBtns = qsa('[data-testid="titlebar-more-actions"]');
    for (let i = 0; i < moreBtns.length; i++) {
      const el = moreBtns[i];
      if (el.parentElement && el.getBoundingClientRect().width > 0) return { parent: el.parentElement, before: el };
    }
    const toolbar = qs('[data-testid="pane-titlebar-toolbar"]');
    if (toolbar) {
      const inner = toolbar.firstElementChild || toolbar;
      return { parent: inner, before: inner.firstElementChild || null };
    }
    return null;
  }

  function injectSidebarButton() {
    let btn = byId('agy-wp-sidebar-btn');
    if (btn && btn.isConnected && btn.nextElementSibling && btn.nextElementSibling.getAttribute('data-testid') === 'titlebar-more-actions') return;
    const loc = findTitlebarAnchor();
    if (!loc || !loc.parent) return;
    if (btn) {
      if (btn.parentNode !== loc.parent || btn.nextElementSibling !== loc.before) loc.parent.insertBefore(btn, loc.before);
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
    btn.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="pointer-events-none" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>';
    loc.parent.insertBefore(btn, loc.before);
    btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openStudioModal(); });
  }

  function hookSidebarScroll() {
    if (!R.ac) return;
    qsa('.agy-shell .bg-sidebar .overflow-y-auto').forEach((sc) => {
      if (sc.dataset.agyWpScrollBound) return;
      sc.dataset.agyWpScrollBound = '1';
      const sync = () => sc.classList.toggle('agy-wp-scrolled', sc.scrollTop > 2);
      sync();
      sc.addEventListener('scroll', sync, { passive: true, signal: R.ac.signal });
    });
  }

  function syncShellMetrics() {
    const shell = findActiveShell();
    if (!shell || !getState().modEnabled) return;
    const ms = getMetricsState();
    const hasHoleAttr = document.body.getAttribute('data-has-browser-hole') === 'true';
    const holeEl = hasHoleAttr ? qs('[data-browser-hole]:not([data-browser-hole="false"])', shell) : null;
    if (holeEl) {
      if (R.shellRo && R.holeEl !== holeEl) {
        try { R.shellRo.observe(holeEl); } catch (e) {}
        R.holeEl = holeEl;
      }
      const hRect = holeEl.getBoundingClientRect();
      if (hRect.width > 1 && hRect.height > 1) {
        const sr = shell.getBoundingClientRect();
        const l = Math.max(0, Math.round(hRect.left - sr.left));
        const t = Math.max(0, Math.round(hRect.top - sr.top));
        const r = Math.max(l, Math.round(hRect.right - sr.left));
        const b = Math.max(t, Math.round(hRect.bottom - sr.top));
        ms.holeClip = `polygon(evenodd,0 0,100% 0,100% 100%,0 100%,0 0,${l}px ${t}px,${r}px ${t}px,${r}px ${b}px,${l}px ${b}px,${l}px ${t}px)`;
        shell.dataset.agyWpHoleActive = '1';
        flushMetricsStyle();
        return;
      }
    }
    R.holeEl = null;
    delete shell.dataset.agyWpHoleActive;
    ms.holeClip = '';
    const sideBody = qs('[data-side-panel-body="true"]', shell);
    if (sideBody) {
      if (hasHoleAttr && qs('[data-browser-hole]:not([data-browser-hole="false"])', sideBody)) sideBody.dataset.agyWpHasHole = '1';
      else if (sideBody.dataset.agyWpHasHole) delete sideBody.dataset.agyWpHasHole;
    }
    flushMetricsStyle();
  }

  function syncAgentResponseCards() {
    const latestTurn = qs('.agy-shell [data-turn-content="latest"]');
    const cards = qsa('.agy-shell [data-testid="agent-response"]:not([data-agy-wp-settled="1"])');
    const toEmpty = [], toVisible = [], toSettle = [];
    for (let i = 0; i < cards.length; i++) {
      const el = cards[i];
      let hasVisible = false;
      for (let j = 0; j < el.children.length; j++) {
        const ch = el.children[j];
        if (ch.classList && (ch.classList.contains('sr-only') || ch.classList.contains('hidden'))) continue;
        if (ch.offsetHeight > 1 || (ch.tagName === 'svg' && ch.getBoundingClientRect().height > 1)) { hasVisible = true; break; }
      }
      if (!hasVisible) {
        if (el.dataset.agyWpResp !== 'empty') toEmpty.push(el);
      } else {
        if (el.dataset.agyWpResp) toVisible.push(el);
        if (!latestTurn || !latestTurn.contains(el)) toSettle.push(el);
      }
    }

    const rawMarked = new Set();
    const shimmers = qsa('.agy-shell [data-main-content-body="true"] .shimmer-text-mask,.agy-shell [data-main-content-body="true"] .shimmer-text-content');
    for (let i = 0; i < shimmers.length; i++) {
      const s = shimmers[i];
      if (s.closest('[data-testid="agent-response"],[data-testid="user-message"],[data-agy-powertools-root]')) continue;
      let host = s;
      while (host.parentElement && !host.parentElement.hasAttribute('data-turn-content') && !host.parentElement.hasAttribute('data-main-content-body') && !host.parentElement.hasAttribute('data-testid')) {
        host = host.parentElement;
      }
      if (host && host !== s && !host.hasAttribute('data-testid') && !host.closest('[data-testid="agent-response"],[data-testid="user-message"]')) rawMarked.add(host);
    }
    if (latestTurn) {
      for (let i = 0; i < latestTurn.children.length; i++) {
        const ch = latestTurn.children[i];
        if (ch.tagName === 'FIELDSET' || ch.hasAttribute('data-testid') || ch.hasAttribute('data-agy-powertools-root')) continue;
        if (ch.classList && (ch.classList.contains('sr-only') || ch.classList.contains('hidden'))) continue;
        if (qs('[data-testid="agent-response"],[data-testid="user-message"],[data-agy-powertools-root]', ch)) continue;
        if (ch.offsetHeight > 1 && (ch.textContent || '').trim()) rawMarked.add(ch);
      }
    }
    const marked = new Set();
    rawMarked.forEach((el) => {
      for (let p = el.parentElement; p; p = p.parentElement) if (rawMarked.has(p)) return;
      marked.add(el);
    });

    for (let i = 0; i < toEmpty.length; i++) toEmpty[i].dataset.agyWpResp = 'empty';
    for (let i = 0; i < toVisible.length; i++) delete toVisible[i].dataset.agyWpResp;
    for (let i = 0; i < toSettle.length; i++) toSettle[i].dataset.agyWpSettled = '1';
    if (marked.size || R.hasStatusCard) {
      qsa('.agy-shell [data-agy-wp-status-card]').forEach((el) => { if (!marked.has(el)) delete el.dataset.agyWpStatusCard; });
      marked.forEach((el) => { if (el.dataset.agyWpStatusCard !== '1') el.dataset.agyWpStatusCard = '1'; });
      R.hasStatusCard = marked.size > 0;
    }
  }

  function syncMarkdownTableWrappers() {
    const tables = qsa('.agy-shell [data-testid="agent-response"] table:not([data-agy-wp-tbl-wrapped])');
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
    const shellChanged = R.metricsShell !== shell;
    if (shellChanged && R.shellRo) {
      try { R.shellRo.disconnect(); } catch (e) {}
      R.shellRo = null;
      R.holeEl = null;
    }
    R.metricsShell = shell;
    if (!R.shellRo && typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(syncShellMetrics);
      ro.observe(shell);
      R.shellRo = ro;
    }
    const holeAttr = document.body ? (document.body.getAttribute('data-has-browser-hole') || '') : '';
    const holeAttrChanged = R.lastHoleAttr !== holeAttr;
    R.lastHoleAttr = holeAttr;
    if (force || shellChanged || holeAttrChanged) syncShellMetrics();
  }

  function tick(forceMetrics = false, hasAddedEl = true) {
    const st = getState();
    injectSidebarButton();
    if (!st.modEnabled) return;
    const isNonChat = syncNonChatState();
    if ((st.wpMode === 'video' && st.customVideo) || (st.wpMode === 'image' && st.customWp)) {
      const liveLayer = byId('agy-wp-bg');
      const liveParent = liveLayer && liveLayer.tagName === 'AGY-WP-BG' ? liveLayer.parentElement : null;
      const layerMounted = Boolean(
        liveParent && liveParent.isConnected
        && liveParent.getAttribute('data-main-content-body') === 'true'
        && !liveParent.hasAttribute('data-agy-management-page')
      );
      if (!layerMounted && findChatBody()) applyConfig({}, { skipSave: true });
    }
    if (forceMetrics || hasAddedEl) {
      hookSidebarScroll();
      if (!isNonChat) syncMarkdownTableWrappers();
    }
    hookShellMetrics(forceMetrics);
    if (!isNonChat) syncAgentResponseCards();
  }

  function scheduleTick(mutations) {
    let attrChanged = false, hasAddedEl = false;
    if (Array.isArray(mutations)) {
      for (let i = 0; i < mutations.length; i++) {
        const m = mutations[i];
        if (m.type === 'attributes') { attrChanged = true; break; }
        if (!hasAddedEl && m.addedNodes && m.addedNodes.length) {
          for (let j = 0; j < m.addedNodes.length; j++) {
            if (m.addedNodes[j].nodeType === 1) { hasAddedEl = true; break; }
          }
        }
      }
    }
    if (hasAddedEl) R.addedEl = true;
    const runScheduled = (force) => {
      const added = Boolean(R.addedEl);
      R.addedEl = false;
      tick(force, added);
    };
    if (attrChanged) {
      R.forceMetrics = true;
      if (R.tickTimer) { clearTimeout(R.tickTimer); R.tickTimer = 0; }
      if (!R.tickRaf) {
        R.tickRaf = requestAnimationFrame(() => {
          R.tickRaf = 0;
          const force = Boolean(R.forceMetrics);
          R.forceMetrics = false;
          runScheduled(force);
        });
      }
      return;
    }
    if (R.tickRaf || R.tickTimer) return;
    if (!byId('agy-wp-sidebar-btn')) {
      R.tickRaf = requestAnimationFrame(() => { R.tickRaf = 0; runScheduled(false); });
    } else {
      R.tickTimer = setTimeout(() => { R.tickTimer = 0; runScheduled(false); }, 220);
    }
  }

  window.__AGY_WP_INTERNAL__ = {
    THEMES, THEME_KEYS, DEFAULT_THEME_KEY, STORAGE_THEME, STORAGE_BUBBLE, STORAGE_INPUT,
    STORAGE_BRIGHTNESS, STORAGE_CHAT_BLUR, STORAGE_MOD_ENABLED, STORAGE_WP_MODE,
    STORAGE_CUSTOM_WP, STORAGE_CUSTOM_VIDEO, STORAGE_SAVED_IMAGES, STORAGE_SAVED_VIDEOS,
    STORAGE_LANG, STORAGE_AUTO_COLOR, canonicalMediaKey, deriveMediaName, mediaKindMeta,
    getMediaLibrary, invalidateStateCache, getState, getEffectiveTheme, resolveMediaUrl,
    applyConfig, updateSlidersFast, syncVideoPlaybackState
  };

  invalidateStateCache();
  stopTimersAndObservers();

  R.ac = new AbortController();
  const sig = R.ac.signal;
  window.addEventListener('storage', invalidateStateCache, { signal: sig });
  window.addEventListener('popstate', () => tick(false, true), { signal: sig });
  window.addEventListener('focus', () => {
    window.__AGY_WP_OCCLUDED__ = false;
    syncTitleBarOverlay();
    syncVideoPlaybackState();
  }, { signal: sig });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) syncTitleBarOverlay();
    syncVideoPlaybackState();
  }, { signal: sig });

  clearDataAttrs(['agy-wp-scroll-bound', 'agy-wp-tbo-mounted', 'agy-wp-settled']);
  ['agy-wp-modal-backdrop', 'agy-wp-sidebar-btn'].forEach((id) => { const el = byId(id); if (el) el.remove(); });
  Object.assign(R, { holeEl: null, lastHoleAttr: '', metricsShell: null, styleCss: '', tboKey: '', storageSynced: false, hasStatusCard: false });

  function attachObserver() {
    const observeRoot = document.body || document.documentElement;
    if (!observeRoot || R.observerTarget === observeRoot) return;
    if (R.observer) { try { R.observer.disconnect(); } catch (e) {} }
    R.observer = new MutationObserver(scheduleTick);
    R.observer.observe(observeRoot, {
      childList: true, subtree: true, attributes: true,
      attributeFilter: ['data-has-browser-hole', 'data-browser-hole']
    });
    R.observerTarget = observeRoot;
  }

  function bootstrapDom() {
    attachObserver();
    if (document.body && document.head) {
      applyConfig({}, { skipSave: true });
      tick(true);
    }
  }

  window.addEventListener('load', () => { bootstrapDom(); scheduleTitleBarSync(); }, { signal: sig });
  bootstrapDom();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrapDom, { once: true, signal: sig });
  }

  return 'agy-wallpaper Engine Ready!';
})();
