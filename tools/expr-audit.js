// 体检：壁纸层的媒体类型、客户端版本一致性、样式表冲突、每帧工作量。
(() => {
  const layer = document.getElementById('cwpe-layer');
  const media = [];
  if (layer) {
    for (const el of layer.querySelectorAll('img, video, canvas')) {
      const cs = getComputedStyle(el);
      media.push({
        tag: el.tagName,
        w: Math.round(el.getBoundingClientRect().width),
        h: Math.round(el.getBoundingClientRect().height),
        opacity: cs.opacity,
        paused: el.tagName === 'VIDEO' ? el.paused : null,
        visible: cs.visibility !== 'hidden' && cs.display !== 'none',
      });
    }
  }

  // 样式表里所有碰输入框的规则（找重复/互相覆盖）
  const sheets = [...document.querySelectorAll('style')].map((s) => ({ id: s.id || '(anon)', len: s.textContent.length }));
  const chat = document.getElementById('cwpe-chat');
  const css = chat ? chat.textContent : '';
  const composerRules = (css.match(/[^{}]*ComposerLayout[^{]*\{[^}]*\}/g) || []).length;

  // 每帧是否有强制同步布局：看 parallax 写的是自定义属性还是几何属性
  const parVar = [...(chat ? [] : [])];
  const rootVar = getComputedStyle(document.documentElement).getPropertyValue('--cwpe-px');

  return JSON.stringify({
    layer: layer ? { children: layer.children.length, media } : null,
    sheets,
    composerRules,
    rootVar: rootVar.trim(),
    fps: (() => { let n = 0; return new Promise ? 'see raf probe' : n; })(),
    cfg: JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}'),
  });
})()