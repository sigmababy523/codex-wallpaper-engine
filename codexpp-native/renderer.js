codexPlus.extension((ctx) => {
  const id = 'codex-wallpaper-engine';
  const marker = 'data-codex-plus-ext';
  const style = document.createElement('style');
  style.id = `codex-plus-ext-${id}-style`;
  style.setAttribute(marker, id);
  style.textContent = `
    html.cwpe-native-active,html.cwpe-native-active body {background:transparent!important;background-image:none!important}
    html.cwpe-native-active :is(#root,[data-app-shell-frame],[data-app-shell-page-surface],[data-app-shell-active-page="true"],[data-app-shell-main-pane],[data-request-input-activity-root]) {background:transparent!important;background-image:none!important}
    .cwpe-native-wall {position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:-1}
    .cwpe-native-wall > :is(img,video) {position:absolute;inset:calc(-1 * var(--cwpe-native-depth));width:calc(100% + 2 * var(--cwpe-native-depth));height:calc(100% + 2 * var(--cwpe-native-depth));max-width:none;max-height:none;object-fit:var(--cwpe-native-fit);will-change:transform}
    .cwpe-native-wall::after {content:"";position:absolute;inset:0;background:rgb(0 0 0 / var(--cwpe-native-dim))}
    html.cwpe-native-glass-active.cwpe-native-glass-sidebar aside.app-shell-left-panel,
    html.cwpe-native-glass-active.cwpe-native-glass-titlebar header[data-app-shell-titlebar="true"],
    html.cwpe-native-glass-active.cwpe-native-glass-composer div[data-composer-dark],
    html.cwpe-native-glass-active.cwpe-native-glass-messages [data-user-message-bubble="true"],
    html.cwpe-native-glass-active.cwpe-native-glass-messages :is([data-local-conversation-final-assistant="true"],[data-final-response="true"]) [data-markdown-text-style="assistant-message"] {
      background:rgba(var(--cwpe-native-glass-rgb),var(--cwpe-native-glass-opacity))!important;
      background-image:none!important;
      backdrop-filter:blur(var(--cwpe-native-glass-blur)) saturate(var(--cwpe-native-glass-saturation))!important;
      -webkit-backdrop-filter:blur(var(--cwpe-native-glass-blur)) saturate(var(--cwpe-native-glass-saturation))!important;
      border:1px solid var(--cwpe-native-glass-edge)!important;
    }
    html.cwpe-native-glass-active.cwpe-native-glass-sidebar aside.app-shell-left-panel {border-radius:0 14px 14px 0!important}
    html.cwpe-native-glass-active.cwpe-native-glass-sidebar :is(aside.app-shell-left-panel>div,#app-shell-sidebar,[data-sidebar-navigation]) {background:transparent!important;background-image:none!important}
    html.cwpe-native-glass-active.cwpe-native-glass-titlebar header[data-app-shell-titlebar="true"] {border-radius:0 0 10px 10px!important}
    html.cwpe-native-glass-active.cwpe-native-glass-composer div[data-composer-dark] {border-radius:18px!important;box-shadow:0 4px 24px rgba(0,0,0,.08)!important}
    html.cwpe-native-glass-active.cwpe-native-glass-composer :is(div[data-composer-input],div[data-composer-footer],div[data-composer-body]) {background:transparent!important;background-image:none!important}
    html.cwpe-native-glass-active.cwpe-native-glass-messages [data-user-message-bubble="true"] {border-radius:14px!important}
    html.cwpe-native-glass-active.cwpe-native-glass-messages :is([data-local-conversation-final-assistant="true"],[data-final-response="true"]) [data-markdown-text-style="assistant-message"] {border-radius:14px!important;padding:14px!important}
    .cwpe-native-panel {--cwpe-fg:var(--codex-plus-text,#171717);--cwpe-muted:var(--codex-plus-text-secondary,#6b7280);--cwpe-border:color-mix(in srgb,var(--cwpe-fg) 24%,transparent);--cwpe-hover:var(--codex-plus-bg-hover,rgba(127,127,127,.1));--cwpe-accent:#2563eb;max-width:520px;margin:auto;padding:24px;display:grid;gap:14px;color:var(--cwpe-fg);font:14px/1.5 var(--font-sans,system-ui,sans-serif);box-sizing:border-box;background:transparent}
    .cwpe-native-panel * {box-sizing:border-box}
    .cwpe-native-panel h2 {margin:0;font-size:18px;font-weight:600;color:var(--cwpe-fg)}
    .cwpe-native-panel label {display:flex;gap:12px;align-items:center;justify-content:space-between;min-height:32px}
    .cwpe-native-panel h3 {margin:4px 0 0;font-size:15px;font-weight:600;color:var(--cwpe-fg)}
    .cwpe-native-panel section {display:grid;gap:8px}
    .cwpe-native-panel hr {width:100%;margin:4px 0;border:0;border-top:1px solid var(--cwpe-border)}
    .cwpe-native-panel output {overflow-wrap:anywhere;color:var(--cwpe-muted);font-size:13px}
    .cwpe-native-panel :is(button,input,select) {font:inherit;color:var(--cwpe-fg)}
    .cwpe-native-panel button {height:32px;padding:0 14px;display:inline-flex;align-items:center;justify-self:start;white-space:nowrap;background:transparent;border:1px solid var(--cwpe-border);border-radius:8px;cursor:pointer}
    .cwpe-native-panel button:hover {background:var(--cwpe-hover)}
    .cwpe-native-panel button:active {background:var(--codex-plus-bg-selected,rgba(127,127,127,.16))}
    .cwpe-native-panel input[type="file"] {-webkit-appearance:auto;appearance:auto;max-width:100%;min-width:0}
    .cwpe-native-panel input[type="file"]::file-selector-button {font:inherit;color:var(--cwpe-fg);height:32px;padding:0 12px;margin-right:10px;background:transparent;border:1px solid var(--cwpe-border);border-radius:8px;cursor:pointer}
    .cwpe-native-panel input[type="file"]::file-selector-button:hover {background:var(--cwpe-hover)}
    .cwpe-native-panel input[type="checkbox"] {-webkit-appearance:auto;appearance:auto;flex:none;width:16px;height:16px;margin:0;accent-color:var(--cwpe-accent);cursor:pointer}
    .cwpe-native-panel input:disabled {opacity:.45;cursor:not-allowed}
    .cwpe-native-panel input[type="range"] {-webkit-appearance:none;appearance:none;flex:1 1 auto;min-width:160px;max-width:260px;height:20px;margin:0;padding:0;background:transparent;cursor:pointer;accent-color:var(--cwpe-accent)}
    .cwpe-native-panel input[type="range"]::-webkit-slider-runnable-track {height:4px;border-radius:999px;background:color-mix(in srgb,var(--cwpe-fg) 22%,transparent)}
    .cwpe-native-panel input[type="range"]::-webkit-slider-thumb {-webkit-appearance:none;appearance:none;width:14px;height:14px;margin-top:-5px;border:0;border-radius:999px;background:var(--cwpe-accent);box-shadow:0 1px 3px rgba(0,0,0,.3)}
    .cwpe-native-panel input[type="range"]::-moz-range-track {height:4px;border-radius:999px;background:color-mix(in srgb,var(--cwpe-fg) 22%,transparent)}
    .cwpe-native-panel input[type="range"]::-moz-range-thumb {width:14px;height:14px;border:0;border-radius:999px;background:var(--cwpe-accent)}
    .cwpe-native-panel select {-webkit-appearance:auto;appearance:auto;height:32px;min-width:120px;padding:0 10px;background:transparent;border:1px solid var(--cwpe-border);border-radius:8px;cursor:pointer}
    .cwpe-native-panel select option {color:CanvasText;background:Canvas}
    .cwpe-native-panel :is(button,input,select):focus-visible {outline:2px solid var(--cwpe-accent);outline-offset:2px}
  `;
  const layer = document.createElement('div');
  layer.className = 'cwpe-native-wall';
  layer.setAttribute(marker, id);
  layer.setAttribute('aria-hidden', 'true');
  const defaults = {
    depth: 24, smoothing: 90, dim: 28, fit: 'cover', follow: true, playing: true,
    glass: true, glassSidebar: true, glassTitlebar: true, glassComposer: true, glassMessages: true,
    glassAlpha: 34, glassBlur: 16, glassSaturation: 140,
  };
  const settings = { ...defaults, ...ctx.storage.get('settings', {}) };
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const legacy = () => !!document.getElementById('cwpe-layer') ||
    (window.__CWPE_NATIVE__ !== true && !!document.querySelector('.cwpe-entry'));
  const options = { durability: 'relaxed' };
  const glassRoot = document.documentElement;
  const glassClasses = ['cwpe-native-active','cwpe-native-glass-active','cwpe-native-glass-dark','cwpe-native-glass-sidebar','cwpe-native-glass-titlebar','cwpe-native-glass-composer','cwpe-native-glass-messages'];
  const previousGlassClasses = new Map(glassClasses.map(name => [name, glassRoot.classList.contains(name)]));
  const glassVars = ['--cwpe-native-glass-rgb','--cwpe-native-glass-opacity','--cwpe-native-glass-blur','--cwpe-native-glass-saturation','--cwpe-native-glass-edge'];
  const previousGlassVars = new Map(glassVars.map(name => [name,{value:glassRoot.style.getPropertyValue(name),priority:glassRoot.style.getPropertyPriority(name)}]));
  let media, url, file, db, raf = 0, point, x = 0, y = 0, generation = 0, disposed = false;
  function syncRoot() {
    const active = !legacy();
    glassRoot.classList.toggle('cwpe-native-active', !!media && active);
    glassRoot.classList.toggle('cwpe-native-glass-active', !!settings.glass && active);
    glassRoot.classList.toggle('cwpe-native-glass-dark', glassRoot.dataset.theme === 'dark');
    for (const [key, enabled] of [['glassSidebar','cwpe-native-glass-sidebar'],['glassTitlebar','cwpe-native-glass-titlebar'],['glassComposer','cwpe-native-glass-composer'],['glassMessages','cwpe-native-glass-messages']]) {
      glassRoot.classList.toggle(enabled, !!settings[key]);
    }
    const dark = glassRoot.dataset.theme === 'dark';
    glassRoot.style.setProperty('--cwpe-native-glass-rgb', dark ? '255,255,255' : '15,23,42');
    glassRoot.style.setProperty('--cwpe-native-glass-opacity', String(settings.glassAlpha / 100 * (dark ? .62 : .28)));
    glassRoot.style.setProperty('--cwpe-native-glass-blur', `${settings.glassBlur}px`);
    glassRoot.style.setProperty('--cwpe-native-glass-saturation', `${settings.glassSaturation}%`);
    glassRoot.style.setProperty('--cwpe-native-glass-edge', dark ? 'rgba(255,255,255,.14)' : 'rgba(15,23,42,.12)');
  }
  const updateLayer = () => {
    syncRoot();
    const depth = settings.follow && !reduce.matches ? settings.depth : 0;
    layer.style.setProperty('--cwpe-native-depth', `${depth}px`);
    layer.style.setProperty('--cwpe-native-fit', settings.fit);
    layer.style.setProperty('--cwpe-native-dim', settings.dim / 100);
    if (!media) return;
    const ease = 0.72 * (0.025 / 0.72) ** (settings.smoothing / 100);
    const ms = Math.round(-4000 / (120 * Math.log1p(-ease)));
    media.style.transition = depth ? `transform ${ms}ms cubic-bezier(.16,.64,.37,1)` : '';
    if (!depth || Math.abs(x) > depth || Math.abs(y) > depth) resetPosition();
  };
  const resetPointer = () => { point = undefined; };
  function resetPosition() {
    resetPointer();
    x = y = 0;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    if (media) media.style.transform = '';
  }
  function clear() {
    resetPosition();
    if (media?.tagName === 'VIDEO') {
      media.pause();
      media.removeAttribute('src');
      media.load();
    } else media?.removeAttribute('src');
    media?.remove();
    if (url) URL.revokeObjectURL(url);
    media = url = undefined;
    syncRoot();
  }
  function syncPlaying() {
    if (media?.tagName !== 'VIDEO') return;
    if (!settings.playing || document.hidden || legacy()) media.pause();
    else media.play().catch(() => {});
  }
  function apply() {
    const requested = ++generation;
    clear();
    if (!file || legacy() || disposed) return;
    const video = file.type.startsWith('video/');
    const node = document.createElement(video ? 'video' : 'img');
    node.setAttribute(marker, id);
    if (video) {
      node.muted = true;
      node.loop = true;
      node.playsInline = true;
    } else node.alt = '';
    const ready = () => {
      if (requested === generation) syncRoot();
    };
    node.addEventListener(video ? 'loadeddata' : 'load', ready, { once: true });
    node.addEventListener('error', () => {
      if (requested !== generation) return;
      clear();
      ctx.toast('无法解码这张壁纸，请选择其他图片或视频。', { type: 'error' });
    }, { once: true });
    media = node;
    url = URL.createObjectURL(file);
    layer.append(node);
    updateLayer();
    node.src = url;
    syncPlaying();
  }
  const database = new Promise((resolve, reject) => {
    const request = indexedDB.open('codexpp-wallpaper-engine-native', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('wallpaper');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      if (disposed) request.result.close();
      else db = request.result;
      resolve(request.result);
    };
  });
  async function stored(mode, operation) {
    const connection = await database;
    if (disposed) return;
    return new Promise((resolve, reject) => {
      const tx = connection.transaction('wallpaper', mode, options);
      const request = operation(tx.objectStore('wallpaper'));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  }
  let changed = false;
  stored('readonly', store => store.get('current')).then(saved => {
    if (!disposed && !changed) { file = saved; apply(); }
  }).catch(() => { if (!disposed) ctx.toast('无法读取已保存的壁纸。', { type: 'warn' }); });
  ctx.effect(() => {
    document.head.append(style);
    document.body.prepend(layer);
    syncRoot();
    return () => {
      disposed = true;
      generation++;
      clear();
      layer.remove();
      style.remove();
      for (const [name, present] of previousGlassClasses) glassRoot.classList.toggle(name, present);
      for (const [name, saved] of previousGlassVars) {
        glassRoot.style.removeProperty(name);
        if (saved.value) glassRoot.style.setProperty(name, saved.value, saved.priority);
      }
      db?.close();
    };
  });
  let hasLegacy = legacy();
  ctx.onScan(() => {
    const next = legacy();
    syncRoot();
    if (next !== hasLegacy) { hasLegacy = next; apply(); }
  });
  ctx.listen(document, 'visibilitychange', syncPlaying);
  ctx.listen(document, 'pointerleave', resetPointer);
  ctx.listen(window, 'blur', resetPointer);
  ctx.listen(reduce, 'change', updateLayer);
  ctx.listen(document, 'pointermove', e => {
    const depth = settings.depth;
    if (!media || !settings.follow || !depth || reduce.matches) return;
    const last = point;
    point = [e.clientX, e.clientY];
    if (!last || (point[0] === last[0] && point[1] === last[1])) return;
    const bound = n => Math.max(-depth, Math.min(depth, n));
    x = bound(x - (point[0] - last[0]) * depth / Math.max(1, innerWidth));
    y = bound(y - (point[1] - last[1]) * depth / Math.max(1, innerHeight));
    if (!raf) raf = requestAnimationFrame(() => {
      raf = 0;
      if (media) media.style.transform = `translate3d(${x.toFixed(4)}px,${y.toFixed(4)}px,0)`;
    });
  }, { passive: true });
  const saveSettings = () => ctx.storage.set('settings', settings);
  ctx.registerPage({
    title: '壁纸引擎',
    render({ container }) {
      const panel = document.createElement('div');
      panel.className = 'cwpe-native-panel';
      panel.setAttribute(marker, id);
      container.append(panel);
      const add = (tag, text, parent = panel) => {
        const el = document.createElement(tag);
        el.setAttribute(marker, id);
        if (text) el.textContent = text;
        parent.append(el);
        return el;
      };
      add('h2', '壁纸引擎');
      const pick = add('input', '', add('label', '选择本地壁纸'));
      pick.type = 'file';
      pick.accept = 'image/png,image/jpeg,image/webp,image/gif,image/avif,video/mp4,video/webm,video/ogg,video/quicktime';
      const status = add('output');
      const describe = () => {
        status.textContent = legacy() ? '独立版正在运行，拓展壁纸暂不显示。' : (file?.name || '未选择壁纸');
      };
      describe();
      pick.onchange = async () => {
        const next = pick.files[0];
        if (!next || !/^(image\/(png|jpeg|webp|gif|avif)|video\/(mp4|webm|ogg|quicktime))$/.test(next.type)) return;
        changed = true;
        file = next;
        apply();
        describe();
        try { await stored('readwrite', store => store.put(next, 'current')); }
        catch { ctx.toast('壁纸未保存，重开后需要重新选择。', { type: 'warn' }); }
      };
      const remove = add('button', '移除当前壁纸');
      remove.type = 'button';
      remove.onclick = async () => {
        const previous = file;
        changed = true;
        try {
          await stored('readwrite', store => store.delete('current'));
          if (disposed || file !== previous) return;
          file = undefined;
          pick.value = '';
          apply();
          describe();
        } catch { ctx.toast('无法移除已保存的壁纸。', { type: 'error' }); }
      };
      for (const [key, name] of [['follow', '跟随指针'], ['playing', '播放视频']]) {
        const input = add('input', '', add('label', name));
        input.type = 'checkbox';
        input.checked = settings[key];
        input.onchange = () => { settings[key] = input.checked; saveSettings(); updateLayer(); syncPlaying(); };
      }
      for (const [key, name, max] of [['depth', '视差幅度', 120], ['smoothing', '视差平滑', 95], ['dim', '壁纸遮罩', 100]]) {
        const input = add('input', '', add('label', name));
        input.type = 'range';
        input.min = 0;
        input.max = max;
        input.value = settings[key];
        input.oninput = () => { settings[key] = input.valueAsNumber; updateLayer(); };
        input.onchange = saveSettings;
      }
      const fit = add('select', '', add('label', '铺放方式'));
      for (const [value, label] of [['cover', '填满'], ['contain', '完整显示'], ['fill', '拉伸']]) add('option', label, fit).value = value;
      fit.value = settings.fit;
      fit.onchange = () => { settings.fit = fit.value; saveSettings(); updateLayer(); };

      add('hr', '');
      const glassSection = add('section', '');
      add('h3', '玻璃效果', glassSection);
      const glassInputs = [];
      const syncGlassControls = () => { for (const control of glassInputs) control.disabled = !settings.glass; };
      const glassMaster = add('input', '', add('label', '启用玻璃效果', glassSection));
      glassMaster.type = 'checkbox';
      glassMaster.checked = settings.glass;
      glassMaster.onchange = () => { settings.glass = glassMaster.checked; saveSettings(); syncRoot(); syncGlassControls(); };
      for (const [key, name] of [['glassSidebar','侧边栏'],['glassTitlebar','标题栏'],['glassComposer','输入框'],['glassMessages','消息气泡']]) {
        const input = add('input', '', add('label', name, glassSection));
        input.type = 'checkbox';
        input.checked = settings[key];
        glassInputs.push(input);
        input.onchange = () => { settings[key] = input.checked; saveSettings(); syncRoot(); };
      }
      for (const [key, name, min, max, unit] of [
        ['glassAlpha','透明度',0,60,'%'],
        ['glassBlur','模糊',0,36,'px'],
        ['glassSaturation','饱和度',80,180,'%'],
      ]) {
        const row = add('label', name, glassSection);
        const input = add('input', '', row);
        input.type = 'range';
        input.min = min;
        input.max = max;
        input.value = settings[key];
        const value = add('output', '', row);
        const paint = () => { value.textContent = `${input.value}${unit}`; };
        paint();
        glassInputs.push(input);
        input.oninput = () => { settings[key] = input.valueAsNumber; paint(); syncRoot(); };
        input.onchange = saveSettings;
      }
      syncGlassControls();
    },
  }, { navLabel: '壁纸引擎', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m3 16 5-5 5 5 3-3 5 5"/><circle cx="16" cy="9" r="1"/></svg>' });
});
