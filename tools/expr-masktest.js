(function () {
  var old = document.getElementById('cwpe-blurtest');
  if (old) old.remove();
  var d = document.createElement('div');
  d.id = 'cwpe-blurtest';
  d.style.cssText = 'position:fixed!important;left:600px!important;top:300px!important;width:300px!important;height:300px!important;z-index:2147483600!important;background:rgba(255,255,255,.35)!important;backdrop-filter:blur(24px) saturate(140%)!important;-webkit-backdrop-filter:blur(24px) saturate(140%)!important;pointer-events:none!important;-webkit-mask-image:radial-gradient(circle at 150px 150px, transparent 60px, #000 61px)!important;mask-image:radial-gradient(circle at 150px 150px, transparent 60px, #000 61px)!important;';
  document.body.appendChild(d);
  return 'ok';
})()