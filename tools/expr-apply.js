(() => {
  // 直接调用页面的应用函数：改完配置后需要重建样式表
  const w = window;
  const hasApply = typeof w.__CWPE_APPLY__ === 'function';
  if (hasApply) w.__CWPE_APPLY__();
  return JSON.stringify({ hasApply });
})()
