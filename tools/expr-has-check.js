(() => {
  // 1) :has() 规则到底命中了几层
  const matched = document.querySelectorAll(':is(div, section, form):not(main, body, html):has([class*="ComposerLayoutBody"])');
  const mainBg = (() => { const m = document.querySelector('main'); return m ? getComputedStyle(m).backgroundColor : null; })();

  // 2) 造一个"骨架态"：方角实色包装 + 里面一个输入框本体，看规则能不能压住
  const wrap = document.createElement('div');
  wrap.className = 'fake-skeleton-wrap';
  wrap.style.cssText = 'position:fixed;left:20px;top:20px;width:300px;height:80px;background-color:rgb(12,12,12);z-index:9999';
  const inner = document.createElement('div');
  inner.className = 'ComposerLayoutBody-test';
  inner.style.cssText = 'width:280px;height:60px;margin:10px;background:rgba(43,43,43,.52);border-radius:22px';
  wrap.appendChild(inner);
  document.body.appendChild(wrap);
  const wrapBg = getComputedStyle(wrap).backgroundColor;
  wrap.remove();

  return JSON.stringify({ hasMatches: matched.length, mainBg, skeletonWrapBg: wrapBg });
})()
