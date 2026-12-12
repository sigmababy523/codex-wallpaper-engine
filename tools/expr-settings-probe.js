fetch('http://127.0.0.1:9327/cwpe/settings').then(function (r) { return r.json(); }).then(function (j) {
  var s = j && j.settings ? j.settings : j;
  return JSON.stringify({ keys: Object.keys(j).slice(0, 8), side: s.cwpeGlassSidebar, tb: s.cwpeGlassTitlebar, glass: s.glass, radius: s.cwpeRadiusSidebar });
})