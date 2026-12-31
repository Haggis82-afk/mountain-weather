(function () {
  var VERSION = 25;
  var $ = function (id) { return document.getElementById(id); };
  var get = function (k, d) { try { var v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } };
  function put(k, v) {
    for (var n = 0; n < 40; n++) {
      try { localStorage.setItem(k, JSON.stringify(v)); return; } catch (e) {
        // Full: drop the oldest forecast that isn't a saved hill.
        var old = Object.keys(localStorage).filter(function (x) { return x.indexOf('fc:') === 0 && x !== k && saved.indexOf(x.slice(3)) < 0; })
          .sort(function (a, b) { return get(a, {}).t - get(b, {}).t; })[0];
        if (!old) return; localStorage.removeItem(old);
      }
    }
  }
  var hills = HILLS.map(function (h) { return { id: h[0] + '|' + h[2], name: h[0], m: h[1], lat: h[2], lon: h[3], kind: h[4] === 'M' ? 'Munro' : 'Corbett', area: h[5], url: 'https://www.walkhighlands.co.uk/' + (h[4] === 'M' ? 'munros/' : 'corbetts/') + h[6] }; });
  var byId = {}; hills.forEach(function (h) { byId[h.id] = h; });
  // Only Munros are ever recommended. Corbetts can still be looked up by name.
  var munros = hills.filter(function (h) { return h.kind === 'Munro'; });
  var saved = get('saved', []).filter(function (x) { return byId[x]; });
  var hill = byId[get('hill', '')] || hills[0], limit = get('limit', 25), day = 0, sel = null, tab = 'hill', data = null;

  var plain = function (s) { return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '').toLowerCase(); };
  var ft = function (m) { return Math.round(m * 3.28084).toLocaleString('en-GB'); };
  var now = function (t) { return (t ? new Date(t) : new Date()).toLocaleString('sv-SE', { timeZone: 'Europe/London' }).replace(' ', 'T').slice(0, 16); };
  var hh = function (t) { return t.slice(11, 16); };
  var hourAfter = function (t) { return ('0' + (+t.slice(11, 13) + 1) % 24).slice(-2) + ':00'; };
  var compass = function (d) { return d === null || d === undefined ? '' : ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(d / 45) % 8]; };
  var ago = function (t) { var m = Math.round((Date.now() - t) / 60000); return m < 2 ? 'just now' : m < 60 ? m + ' minutes ago' : m < 2880 ? Math.round(m / 60) + (m < 90 ? ' hour ago' : ' hours ago') : Math.round(m / 1440) + ' days ago'; };
  var deg = function (t) { return (Math.round(t) || 0) + '°'; };
  var windWarn = function () { return limit < 35 ? '' : '<p class="warn">' + limit + ' mph is a high limit. Walking is hard work in that, and gusts can knock you off your feet. The ratings here assume you are happy with it.</p>'; };
  // Solid colours for ratings: dark green down through yellow and orange to dark red, or grey where there is simply nothing to see.
  var SOLID = { 'Very good': 'sv', Good: 'sg', Fair: 'sa', Iffy: 'so', Possible: 'sa', Slim: 'sa', Poor: 'sr2', Bad: 'sw', Unlikely: 'sn', Late: 'sn' };
  var level = function (v, g, r) { return v <= g ? 'g' : v <= r ? 'a' : 'r'; };
  // Wind gets an extra step: orange is over your limit but only just, red is well over.
  var windLevel = function (W, gust) { var v = Math.max(W, gust / 1.5); return v <= limit * .8 ? 'g' : v <= limit ? 'a' : v <= Calc.iffyMax(limit) ? 'o' : 'r'; };
  var isBad = function (l) { return l === 'Poor' || l === 'Bad'; }, isGood = function (l) { return l === 'Good' || l === 'Very good'; };
  // Forecasts hold up for about four days. After that the days are shown faded, with a question mark.
  var far = function (date) { return Math.round((Date.parse(date) - Date.parse(now().slice(0, 10))) / 864e5) > 3; };
  var rough = function (date) { return far(date) ? '<p class="rough">Rough guide only. Too far off to plan on.</p>' : ''; };
  var dayTab = function (date, i, on, word) { var t = new Date(date + 'T12:00'); return '<button data-i="' + i + '" class="' + SOLID[word] + (far(date) ? ' far' : '') + (on ? ' on' : '') + '"' + (on ? ' aria-current="true"' : '') + '><b>' + (date === now().slice(0, 10) ? 'Today' : t.toLocaleDateString('en-GB', { weekday: 'short' }) + ' ' + t.getDate()) + '</b><small>' + word + (far(date) && word !== 'Late' ? '?' : '') + '</small></button>'; };
  var strip = function (f) { return '<div class="facts">' + f.map(function (p) { return '<span class="' + p[2] + '"><b>' + p[0] + '</b>' + p[1] + '</span>'; }).join('') + '</div>'; };
  function banner(s) { $('banner').hidden = !s; $('banner').textContent = s || ''; }

  // ---------- forecast data ----------
  var SURF = ['precipitation', 'precipitation_probability', 'cloud_cover_low', 'cloud_cover_mid', 'cloud_cover_high', 'visibility', 'wind_speed_10m', 'wind_gusts_10m'];
  var busyNow = false; // the free forecast service has an hourly limit
  var sorry = function () { return busyNow ? 'The forecast service has had too many requests from this connection. Try mobile data, or try again later.' : "Can't get the forecast. Check your connection and try again."; };
  var offline = function () { return busyNow ? 'The forecast service is busy.' : 'No connection.'; };
  function api(points, days, dir, extra) {
    var vars = SURF.concat(extra || []);
    Calc.LEVELS.forEach(function (p) {
      ['temperature', 'relative_humidity', 'wind_speed', 'geopotential_height'].concat(dir ? ['wind_direction'] : []).forEach(function (n) { vars.push(n + '_' + p + 'hPa'); });
    });
    var j = function (k) { return points.map(function (p) { return p[k]; }).join(','); };
    var stop = new AbortController(), timer = setTimeout(function () { stop.abort(); }, 25000);
    return fetch('https://api.open-meteo.com/v1/forecast?latitude=' + j('lat') + '&longitude=' + j('lon') + '&hourly=' + vars.join(',') +
      '&daily=sunrise,sunset&models=ukmo_seamless&wind_speed_unit=mph&timezone=Europe%2FLondon&forecast_days=' + days, { signal: stop.signal })
      .then(function (r) { busyNow = r.status === 429; if (!r.ok) throw new Error('forecast ' + r.status); return r.json(); }, function (e) { busyNow = false; throw e; })
      .then(function (r) { [].concat(r).forEach(ahead); return r; })
      .finally(function () { clearTimeout(timer); });
  }
  // The service gives rain and gusts for the hour just gone. Move them so 14:00 means 14:00 to 15:00.
  function ahead(r) { ['precipitation', 'precipitation_probability', 'wind_gusts_10m'].forEach(function (k) { var a = r.hourly[k]; if (a && a.length > 1) r.hourly[k] = a.slice(1).concat(a[a.length - 1]); }); }
  var busy = {};
  function load(h, maxAge) {
    var old = get('fc:' + h.id, null);
    if (old && Date.now() - old.t < maxAge) { snap(h, old); return Promise.resolve(old); }
    if (!busy[h.id]) busy[h.id] = api([h], 7, true).then(function (d) {
      var rec = { t: Date.now(), hourly: d.hourly, daily: d.daily }; put('fc:' + h.id, rec); snap(h, rec); return rec;
    }).finally(function () { delete busy[h.id]; });
    return busy[h.id];
  }
  // Keep the forecast seen for each day, so a walk can be compared with it afterwards.
  // Once a day reaches 9am its forecast is left alone: that is the one you set off with.
  function snap(h, rec) {
    var key = 'seen:' + h.id, seen = get(key, {}), made = now(rec.t), old = now(Date.now() - 10 * 864e5).slice(0, 10), days = {};
    rec.hourly.time.forEach(function (t, i) {
      var d = t.slice(0, 10), hr = t.slice(11, 13); if (hr < '05' || hr > '22' || seen[d] && (made >= d + 'T09:00' || seen[d].t >= rec.t)) return;
      var x = Calc.hour(rec.hourly, i, h.m); if (!x) return;
      (days[d] = days[d] || { t: rec.t, h: {} }).h[hr] = [Math.round(x.W), Math.round(x.gust), Math.round(x.T), x.clear, Math.round(x.rain * 10) / 10, x.snow ? 1 : 0, Math.round(x.inv.score * 100) / 100];
    });
    if (!Object.keys(days).length) return;
    Object.keys(days).forEach(function (d) { seen[d] = days[d]; });
    Object.keys(seen).forEach(function (d) { if (d < old) delete seen[d]; });
    put(key, seen);
    var all = Object.keys(localStorage).filter(function (k) { return k.indexOf('seen:') === 0; });
    if (all.length > 60) all.map(function (k) { var s = get(k, {}); return [Math.max.apply(null, [0].concat(Object.keys(s).map(function (d) { return s[d].t; }))), k]; }).sort(function (a, b) { return a[0] - b[0]; }).slice(0, all.length - 60).forEach(function (p) { localStorage.removeItem(p[1]); });
  }
  // Every hour still worth showing, grouped by day.
  function build(rec, top) {
    var n = now().slice(0, 13), today = n.slice(0, 10), days = [];
    rec.daily.time.forEach(function (d, k) {
      if (d < today) return;
      var hs = [];
      rec.hourly.time.forEach(function (t, i) { if (t.slice(0, 10) === d && t.slice(0, 13) >= n) { var x = Calc.hour(rec.hourly, i, top); if (x) hs.push(x); } });
      if (!hs.length) return;
      var up = rec.daily.sunrise[k], down = rec.daily.sunset[k];
      hs.forEach(function (x) { x.light = hourAfter(x.time) > hh(up) && x.time < down; });
      days.push({ date: d, up: up, down: down, hours: hs });
    });
    return days;
  }

  // ---------- hill screen ----------
  function pick(h) {
    hill = h; put('hill', h.id); day = 0; sel = null; $('results').hidden = true; $('q').value = '';
    how = false; drawWalks(); show('hill'); refresh(); if (window.scrollTo) scrollTo(0, 0);
  }
  function refresh() {
    var h = hill; data = get('fc:' + h.id, null); draw();
    load(h, 30 * 60000).then(function (r) { if (h !== hill) return; data = r; banner(''); draw(); }, function () {
      if (h !== hill) return;
      banner(data ? offline() + ' Showing the forecast saved ' + ago(data.t) + '.' : ''); draw(true);
    });
  }
  function chips() {
    $('saved').innerHTML = '';
    saved.forEach(function (id) { var b = document.createElement('button'); b.textContent = byId[id].name.replace(/ \(.*\)$/, ''); b.className = byId[id] === hill ? 'on' : ''; b.onclick = function () { pick(byId[id]); }; $('saved').appendChild(b); });
  }
  // A slice through the hill, to scale in height and tinted like a map: green low down, brown then grey on the tops.
  function cut(x) {
    var Y = function (z) { return 236 - z / 1500 * 216; }, t = hill.m, s = '', r = function (n) { return Math.round(n * 10) / 10; };
    var pts = [[0, 140], [34, t * .2], [62, t * .27], [84, t * .42], [108, t * .5], [126, t * .66], [142, t * .71], [160, t * .82], [176, t * .93], [190, t], [201, t * .985], [214, t * .87], [230, t * .8], [246, t * .62], [268, t * .55], [292, t * .4], [330, t * .33], [372, t * .2], [440, 120], [520, 60]];
    var line = pts.map(function (p) { return p[0] + ' ' + r(Y(p[1])); }).join(' L'), tint = [[0, '#c9dca6'], [300, '#e3dfa4'], [600, '#d9b87c'], [900, '#b98d62'], [1150, '#a99a92']];
    s += '<defs><clipPath id="hillclip"><path d="M' + line + ' L520 240 L0 240Z"/></clipPath></defs><rect width="520" height="240" fill="#a9cfe4"/><g clip-path="url(#hillclip)">';
    tint.forEach(function (b, k) { s += '<rect width="520" y="' + (k === 4 ? 0 : r(Y(tint[k + 1][0]))) + '" height="' + r(Y(b[0]) - (k === 4 ? 0 : Y(tint[k + 1][0])) + (k ? .5 : 6)) + '" fill="' + b[1] + '"/>'; });
    for (var z = 100; z < 1400; z += 50) s += '<line x2="520" y1="' + r(Y(z)) + '" y2="' + r(Y(z)) + '" stroke="#8f4a1d" stroke-width="' + (z % 250 ? .5 : 1.4) + '" opacity=".6"/>';
    s += '</g><path d="M' + line + '" fill="none" stroke="#5f3414" stroke-width="2.5" stroke-linejoin="round"/>';
    x.bands.forEach(function (b) {
      var a = Y(Math.min(b[1], 1580)), c = Y(b[0]), d = 'M0 ' + r(a); if (c <= a) return;
      for (var u = 0; u < 520; u += 40) d += ' q20 ' + (u / 40 % 2 ? -7 : -12) + ' 40 0';
      d += ' L520 ' + r(c); if (b[0] > 60) for (u = 0; u < 520; u += 52) d += ' q-26 7 -52 0'; else d += ' L0 ' + r(c);
      s += '<path d="' + d + 'Z" fill="#fff" opacity=".8"/>';
    });
    [250, 500, 750, 1000, 1250].forEach(function (z) { s += '<text class="m" x="16" y="' + r(Y(z) + 4) + '">' + z + ' m</text>'; });
    if (x.freeze !== null && x.freeze < 1450) { var f = r(Y(x.freeze)), up = x.freeze < 120 || x.freeze > t ? -7 : 17; s += '<line x1="0" x2="520" y1="' + f + '" y2="' + f + '" stroke="#1c6a9c" stroke-width="2.5" stroke-dasharray="9 5"/><text class="f" x="74" y="' + r(f + up) + '">Freezing level ' + x.freeze + ' m</text>'; }
    var mark = function (px, z, p) { var y = r(Y(z)); return '<line x1="' + px + '" x2="352" y1="' + y + '" y2="' + y + '" stroke="#23281f"/><circle cx="' + px + '" cy="' + y + '" r="4.5" fill="#23281f"/><text class="w" x="358" y="' + r(y + 6) + '">' + Math.round(p.W) + ' mph, ' + deg(p.T) + '</text>'; };
    s += mark(190, t, x) + mark(273, t * .5, x.mid) + '<circle cx="436" cy="' + r(Y(120)) + '" r="4.5" fill="#23281f"/><text class="w" x="404" y="' + r(Y(120) - 13) + '">' + Math.round(x.start.W) + ' mph, ' + deg(x.start.T) + '</text>';
    return '<svg class="cut" viewBox="0 0 520 240" role="img" aria-label="' + hill.name + ' from glen to summit: cloud, freezing level, wind and temperature">' + s + '</svg>';
  }
  function cloudWords(x) {
    var on = x.bands.filter(function (b) { return b[0] <= hill.m && b[1] >= hill.m - 25; })[0], under = x.bands.filter(function (b) { return b[1] < hill.m - 25; }).pop(), over = x.bands.filter(function (b) { return b[0] > hill.m; })[0];
    if (on) return on[0] < 100 ? 'Cloud from the glens to the top.' : 'Cloud base about ' + on[0] + ' m, so the summit is in it.';
    if (under) return 'Cloud below you, with its top about ' + under[1] + ' m.';
    return over ? 'Cloud base about ' + over[0] + ' m, above the summit.' : 'Little or no low cloud expected.';
  }
  function draw(failed) {
    chips(); var el = $('forecast'), isSaved = saved.indexOf(hill.id) >= 0;
    var head = '<div class="top"><div><h1>' + hill.name + '</h1><div class="note">' + hill.kind + ', ' + hill.m + ' m (' + ft(hill.m) + ' ft). ' + hill.area + '. <a href="' + hill.url + '" target="_blank" rel="noopener">Routes on Walkhighlands</a></div></div><div class="two"><button id="how">How was it?</button><button id="save" aria-pressed="' + isSaved + '">' + (isSaved ? 'Saved' : 'Save this hill') + '</button></div></div>';
    var bind = function () { $('how').onclick = function () { how = true; drawWalks(); $('walks').scrollIntoView({ block: 'start' }); }; $('save').onclick = function () { saved = isSaved ? saved.filter(function (i) { return i !== hill.id; }) : saved.concat(hill.id); put('saved', saved); draw(failed); }; };
    var days = data ? build(data, hill.m) : [];
    if (!days.length) { el.innerHTML = head + '<p>' + (failed ? sorry() : 'Getting the forecast…') + '</p>' + (failed ? '<button id="again">Try again</button>' : ''); bind(); if ($('again')) $('again').onclick = refresh; return; }
    day = Math.min(day, days.length - 1); var d = days[day], light = d.hours.filter(function (x) { return x.light; });
    // The same rating as the Best areas list, so the two screens agree.
    var out = function (q) { return Calc.dayOut(q.hours.filter(function (y) { return y.light; }), limit); }, word = function (q) { var o = out(q); return o ? Calc.outLabel(o.s) : 'Late'; };
    var w = Calc.bestWindow(light, limit), today = word(d), o = out(d);
    if (w && w.kind === 'none' && o && !isBad(today)) w = { kind: 'near', hours: light.filter(function (y) { return y.time >= o.from && y.time <= o.to; }) };
    var x = d.hours.filter(function (y) { return y.time === sel; })[0] || (w ? w.hours[0] : d.hours[0]);
    var wear = Calc.layers(w ? w.hours : d.hours), win = '';
    if (w) {
      var a = w.hours, max = function (f) { return Math.round(Math.max.apply(null, a.map(f))); }, span = hh(a[0].time) + ' to ' + hourAfter(a[a.length - 1].time);
      var detail = 'Summit wind up to ' + max(function (y) { return y.W; }) + ' mph, gusts ' + max(function (y) { return y.gust; }) + '. Feels like ' + deg(Math.min.apply(null, a.map(function (y) { return y.feels; }))) + '. Clear summit chance up to ' + max(function (y) { return y.clear; }) + '%.';
      var over = today === 'Iffy' && max(function (y) { return y.W; }) > limit;
      win = '<div class="window ' + SOLID[today] + '"><b>' + (today === 'Late' ? 'Not much daylight left' : today === 'Iffy' ? (over ? 'Over your wind limit' : 'Could be okay') : !isBad(today) ? 'Go ' + span : Math.min.apply(null, a.map(function (y) { return y.W; })) > limit ? 'Too windy on top' : w.kind === 'none' ? 'Bad day for this hill' : 'Only a short spell') + '</b>' +
        (today === 'Late' || w.kind === 'none' ? 'The least bad spell is ' + span + '. ' : today === 'Iffy' && w.kind === 'near' ? 'The best of it is ' + span + (over ? ', if you are happy with more wind. ' : '. ') : w.kind === 'near' ? 'Windy, and close to your limit. ' : (today === 'Iffy' || isBad(today) ? 'The best of it is ' + span + ': ' : '') + (w.kind === 'clear' ? 'Dry, with a fair chance of a clear top. ' : 'Dry, but the top may be in cloud. ')) + detail + '</div>';
    } else win = '<div class="window sn"><b>It\'s dark now. See tomorrow</b></div>';
    var cl = level; el.classList.toggle('isfar', far(d.date)); win = win.replace(/<\/div>$/, avWarn(hill, d.date, !w) + rough(d.date) + '</div>') + (avOff() ? '' : avHill(hill, d.date, 'Avalanche hazard'));
    el.innerHTML = head + '<div class="days">' + days.map(function (q, i) { return dayTab(q.date, i, i === day, word(q)); }).join('') + '</div>' + cut(x) + '<p>At ' + hh(x.time) + ': ' + cloudWords(x).replace(/^./, function (c) { return c.toLowerCase(); }) + ' Clear summit chance ' + x.clear + '%. Cloud inversion ' + Calc.invLabel(x.inv.score).toLowerCase() + '.</p>' + win +
      '<div class="limit"><label for="lim">Most summit wind I\'d walk in</label><select id="lim">' + [15, 20, 25, 30, 35, 40].map(function (v) { return '<option value="' + v + '"' + (v === limit ? ' selected' : '') + '>' + v + ' mph</option>'; }).join('') + '</select></div>' + windWarn() +
      '<h2>Hour by hour at the summit</h2><div class="scroll"><table><thead><tr><th>Time</th><th>Wind, gust<br>mph</th><th>Temp</th><th>Feels</th><th>Rain or snow<br>mm</th><th>Clear<br>top</th></tr></thead><tbody>' +
      d.hours.map(function (y) { return '<tr data-t="' + y.time + '" class="' + (y === x ? 'sel ' : '') + (y.light ? '' : 'dark') + '"><td><button aria-label="Show ' + hh(y.time) + '">' + hh(y.time) + '</button></td><td class="' + windLevel(y.W, y.gust) + '">' + compass(y.D) + ' ' + Math.round(y.W) + ', ' + Math.round(y.gust) + '</td><td>' + deg(y.T) + '</td><td>' + deg(y.feels) + '</td><td class="' + cl(y.rain, .1, 1) + '">' + (y.rain < .05 ? 'Dry' : y.rain.toFixed(1) + (y.snow ? ' snow' : '')) + '</td><td class="' + cl(100 - y.clear, 40, 70) + '">' + y.clear + '%</td></tr>'; }).join('') + '</tbody></table></div>' +
      '<h2>What to wear</h2>' + (wear.icy ? '<p class="warn">Below freezing at the top. Expect ice or hard snow, and take an ice axe and crampons if there is snow lying and you know how to use them.</p>' : '') +
      '<div class="wear">' + [['Setting off, feels like ' + deg(wear.start), wear.off], ['On the summit, feels like ' + deg(wear.cold), wear.top], ['In the bag', wear.bag]].map(function (g) { return '<div><h3>' + g[0] + '</h3><ul>' + g[1].map(function (i) { return '<li>' + i + '</li>'; }).join('') + '</ul></div>'; }).join('') + '</div>' +
      '<p class="note">Sunrise ' + hh(d.up) + ', sunset ' + hh(d.down) + '. Forecast fetched ' + ago(data.t) + '.' + (day > 1 ? ' More than two days out, so treat times and cloud as rough.' : '') + '</p>';
    bind();
    el.querySelectorAll('.days button').forEach(function (b) { b.onclick = function () { day = +b.dataset.i; sel = null; draw(); }; });
    el.querySelectorAll('tbody tr').forEach(function (r) { r.onclick = function () { sel = r.dataset.t; draw(); }; });
    $('lim').onchange = function () { limit = +this.value; put('limit', limit); draw(); };
  }
  // ---------- where I am now ----------
  var here = get('here', null), hereN = get('hereN', 6), hereTop = 0, hereRun = 0;
  function locate() {
    var ask = function (o) { return new Promise(function (yes, no) { navigator.geolocation ? navigator.geolocation.getCurrentPosition(yes, no, o) : no({ code: 2 }); }); };
    // GPS first. Indoors that can fail, so then take the rougher position from masts and wifi.
    return ask({ enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }).catch(function (e) { if (e.code === 1) throw e; return ask({ enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 }); });
  }
  function loadHere() {
    var run = ++hereRun, live = function () { return run === hereRun && tab === 'here'; };
    var fail = function (s) { if (!live()) return; if (here && hereHours().length) { banner(s + ' Showing the forecast for where you were ' + ago(here.t) + '.'); drawHere(''); } else drawHere(s); };
    drawHere();
    locate().then(function (p) {
      var at = { lat: +p.coords.latitude.toFixed(3), lon: +p.coords.longitude.toFixed(3) }, acc = p.coords.accuracy;
      if (here && Math.hypot(here.lat - at.lat, (here.lon - at.lon) * .56) < .003 && Date.now() - here.t < 15 * 60000) { if (live()) { banner(''); drawHere(''); } return; }
      return api([at], 3, true, ['temperature_2m', 'cloud_cover', 'wind_direction_10m']).then(function (d) {
        var next = { t: Date.now(), lat: at.lat, lon: at.lon, acc: acc, m: Math.max(0, Math.round(d.elevation || 0)), hourly: d.hourly, daily: d.daily };
        if (run !== hereRun) return;
        here = next; if (hereTop < here.m + 50) hereTop = 0; put('here', here); if (live()) { banner(''); drawHere(''); }
      }, function () { fail(sorry()); });
    }, function (e) { fail(e.code === 1 ? "This app isn't allowed to see your location. Allow location for it in your phone or browser settings, then try again." : "Can't find where you are. Check location is switched on, then try again."); });
  }
  function hereHours() {
    var h = here.hourly, n = now().slice(0, 13), out = [];
    h.time.forEach(function (t, i) {
      if (t.slice(0, 13) < n || out.length >= hereN) return;
      var k = here.daily.time.indexOf(t.slice(0, 10)), light = k >= 0 && hourAfter(t) > hh(here.daily.sunrise[k]) && t < here.daily.sunset[k];
      var up = hereTop ? Calc.hour(h, i, hereTop) : null, v = function (q) { return h[q] ? h[q][i] : null; }, x;
      if (up) x = { T: up.T, W: up.W, gust: up.gust, D: up.D, feels: up.feels, cloud: up.bands.some(function (b) { return b[0] <= hereTop && b[1] >= hereTop; }) };
      else { if (hereTop || v('temperature_2m') === null || v('wind_speed_10m') === null) return; x = { T: v('temperature_2m'), W: v('wind_speed_10m'), gust: Math.max(v('wind_gusts_10m') || 0, v('wind_speed_10m')), D: v('wind_direction_10m') }; x.feels = Calc.feels(x.T, x.W); }
      x.time = t; x.light = light; x.rain = v('precipitation') || 0; x.wet = x.rain >= .1; x.snow = x.T < 1;
      var c = v('cloud_cover'), vis = v('visibility');
      x.word = x.wet ? (x.rain >= 4 ? 'Heavy ' : x.rain < 1 ? 'Light ' : '') + (x.snow ? 'snow' : 'rain') : x.cloud ? 'In cloud' : !hereTop && vis !== null && vis < 1000 ? 'Fog' : c === null ? 'Dry' : c >= 85 ? 'Cloudy' : c >= 40 ? 'Some cloud' : light ? 'Sunny' : 'Clear';
      x.word = x.word.replace(/^./, function (q) { return q.toUpperCase(); });
      out.push(x);
    });
    return out;
  }
  // msg: undefined while still looking, '' when done, otherwise what went wrong.
  function drawHere(msg) {
    var el = $('here'), title = '<h1>Weather where I am</h1>', hs = here ? hereHours() : [];
    if (msg || !hs.length) { el.innerHTML = title + '<p>' + (msg || (msg === '' ? sorry() : 'Finding where you are…')) + '</p>' + (msg === undefined ? '' : '<button id="hagain">Try again</button>'); if ($('hagain')) $('hagain').onclick = loadHere; return; }
    var max = function (k) { return Math.max.apply(null, hs.map(function (x) { return x[k]; })); }, wet = hs.filter(function (x) { return x.wet; }), kind = wet.some(function (x) { return x.snow; }) ? wet.every(function (x) { return x.snow; }) ? 'snow' : 'rain and snow' : 'rain';
    var Kind = kind.replace(/^./, function (c) { return c.toUpperCase(); }), dry = hs.filter(function (x) { return !x.wet && x.time > (wet[0] || x).time; })[0], total = wet.reduce(function (a, x) { return a + x.rain; }, 0);
    var lead = !wet.length ? 'Dry for the next ' + hs.length + ' hours' : wet.length === hs.length ? Kind + ' for the next ' + hs.length + ' hours' : wet[0] === hs[0] ? Kind + ' until about ' + hh(dry.time) : 'Dry until about ' + hh(wet[0].time) + ', then ' + kind;
    var W = max('W'), g = max('gust'), rank = { g: 0, a: 1, o: 2, r: 3 }, worst = Math.max(rank[windLevel(W, g)], rank[level(max('rain'), .099, 1)]);
    var tops = []; for (var z = Math.ceil((here.m + 50) / 100) * 100; z <= 1300; z += 100) tops.push(z);
    el.innerHTML = title + '<p class="note">' + here.lat.toFixed(3) + ', ' + here.lon.toFixed(3) + ', about ' + here.m + ' m up. ' + (here.acc > 1500 ? 'This position could be out by ' + Math.round(here.acc / 1000) + ' km. ' : '') + 'Forecast fetched ' + ago(here.t) + '.' + (msg === undefined ? ' Checking where you are now…' : '') + '</p>' +
      '<div class="seg" role="group" aria-label="How far ahead">' + [3, 6, 12, 24].map(function (n) { return '<button data-n="' + n + '" class="' + (n === hereN ? 'on' : '') + '" aria-pressed="' + (n === hereN) + '">' + n + ' hours</button>'; }).join('') + '</div>' +
      (tops.length ? '<div class="seg" role="group" aria-label="Height">' + [[0, 'Ground level, ' + here.m + ' m'], [1, 'Higher up']].map(function (q) { var on = !q[0] === !hereTop; return '<button data-up="' + q[0] + '" class="' + (on ? 'on' : '') + '" aria-pressed="' + on + '">' + q[1] + '</button>'; }).join('') + '</div>' : '') +
      (hereTop ? '<div class="limit"><label for="htop">Height</label><select id="htop">' + tops.map(function (z) { return '<option value="' + z + '"' + (z === hereTop ? ' selected' : '') + '>' + z + ' m</option>'; }).join('') + '</select></div>' : '') +
      '<div class="window ' + ['sg', 'sa', 'so', 'sr2'][worst] + '"><b>' + lead + '</b>Wind up to ' + Math.round(W) + ' mph, gusts ' + Math.round(g) + '. Feels as cold as ' + deg(Math.min.apply(null, hs.map(function (x) { return x.feels; }))) + '.' + (wet.length ? ' About ' + total.toFixed(1) + ' mm in all.' : '') + '</div>' +
      '<div class="scroll"><table><thead><tr><th>Time</th><th>Weather</th><th>Rain<br>mm</th><th>Wind, gust<br>mph</th><th>Temp</th><th>Feels</th></tr></thead><tbody>' +
      hs.map(function (x) { return '<tr class="' + (x.light ? '' : 'dark') + '"><td>' + hh(x.time) + '</td><td>' + x.word + '</td><td class="' + level(x.rain, .099, 1) + '">' + (x.wet ? x.rain.toFixed(1) : 'Dry') + '</td><td class="' + windLevel(x.W, x.gust) + '">' + compass(x.D) + ' ' + Math.round(x.W) + ', ' + Math.round(x.gust) + '</td><td>' + deg(x.T) + '</td><td>' + deg(x.feels) + '</td></tr>'; }).join('') + '</tbody></table></div>' +
      '<p><button id="hagain">Update for where I am now</button></p><p class="note">Colours use your ' + limit + ' mph wind limit. Your position goes to the forecast service to get this, and the last one is kept on this device.</p>';
    el.querySelectorAll('.seg button').forEach(function (b) { b.onclick = function () { hereN = +b.dataset.n; put('hereN', hereN); drawHere(''); }; });
    if ($('htop')) $('htop').onchange = function () { hereTop = +this.value; drawHere(''); };
    // Higher up starts about 300 m above him, or the highest there is.
    el.querySelectorAll('[data-up]').forEach(function (b) { b.onclick = function () { hereTop = b.dataset.up === '0' ? 0 : hereTop || tops.filter(function (z) { return z >= here.m + 300; })[0] || tops[tops.length - 1]; drawHere(''); }; });
    $('hagain').onclick = loadHere;
  }
  // ---------- how was it ----------
  var walks = get('walks', []), how = false;
  var CLOUD = { clear: 'Clear', mix: 'In and out of cloud', in: 'In cloud' }, RAIN = { dry: 'Dry', some: 'Showers', wet: 'Wet most of the time' };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
  var longDay = function (d) { return new Date(d + 'T12:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }); };
  function said(f) { return f ? 'wind ' + f.W + ' mph (gusts ' + f.gust + '), clear top ' + f.clear + '%, ' + (f.rain > .1 ? f.rain + ' mm ' + (f.snow ? 'snow' : 'rain') : 'dry') + ', ' + f.T + '°, inversion ' + Calc.invLabel(f.inv).toLowerCase() : 'none saved for that day'; }
  function found(w) { return Calc.WINDS[w.wind][0].replace(/^\w/, function (c) { return c.toLowerCase(); }) + ', ' + CLOUD[w.cloud].toLowerCase() + ', ' + RAIN[w.rain].toLowerCase() + (w.inv ? ', saw an inversion' : ''); }
  function drawWalks() {
    var el = $('walks'), opt = function (o, pick) { return o.map(function (p) { return '<option value="' + p[0] + '"' + (p[0] === pick ? ' selected' : '') + '>' + p[1] + '</option>'; }).join(''); }, ask = [['', 'Choose']];
    var pairs = function (o) { return ask.concat(Object.keys(o).map(function (k) { return [k, o[k]]; })); }, html = '';
    if (how) {
      var days = [], hrs = []; for (var i = 0; i < 9; i++) { var d = now(Date.now() - i * 864e5).slice(0, 10); days.push([d, i === 0 ? 'Today' : longDay(d)]); }
      for (var k = 5; k < 23; k++) hrs.push([('0' + k).slice(-2), ('0' + k).slice(-2) + ':00']);
      html = '<h2>How was ' + hill.name.replace(/ \(.*\)$/, '') + '?</h2><form class="form" id="hf"><label>Day<select id="hd">' + opt(days) + '</select></label><label>Time at the top<select id="hh">' + opt(hrs, now().slice(11, 13) < '13' && now().slice(11, 13) >= '05' ? now().slice(11, 13) : '13') + '</select></label>' +
        '<label>Wind at the top<select id="hw" required>' + opt(ask.concat(Calc.WINDS.map(function (w, n) { return [n, w[0]]; }))) + '</select></label><label>View from the top<select id="hc" required>' + opt(pairs(CLOUD)) + '</select></label><label>Rain or snow<select id="hr" required>' + opt(pairs(RAIN)) + '</select></label>' +
        '<label class="tick"><input type="checkbox" id="hi"> Saw a cloud inversion</label><label class="wide">Notes (if you like)<textarea id="hn" rows="2" maxlength="500"></textarea></label><p class="wide warn" id="he" role="alert" hidden></p><div class="wide two"><button type="button" id="hx">Cancel</button><button class="on">Save</button></div></form>';
    }
    if (walks.length) {
      var rated = walks.filter(function (w) { return w.f; }), n = function (k) { return rated.filter(function (w) { return Calc.check(w.f, w)[k]; }).length; };
      html += '<h2>Your walks</h2>' + (rated.length ? '<p>How often the forecast was right, from ' + rated.length + (rated.length === 1 ? ' walk' : ' walks') + ': wind ' + n('wind') + ' of ' + rated.length + ', cloud ' + n('cloud') + ' of ' + rated.length + ', rain ' + n('rain') + ' of ' + rated.length + '.</p>' : '') +
        walks.slice().sort(function (a, b) { return a.date + a.hour < b.date + b.hour ? 1 : -1; }).map(function (w) {
          var c = w.f && Calc.check(w.f, w);
          return '<div class="walk"><b>' + esc(w.name) + '</b>, ' + longDay(w.date) + ', ' + w.hour + ':00<p>Forecast' + (w.f ? ' at ' + hh(now(w.f.t)) + ' on ' + longDay(now(w.f.t).slice(0, 10)).replace(/ \d{4}$/, '') : '') + ': ' + said(w.f) + '.</p><p>You found: ' + found(w) + '.</p>' + (w.note ? '<p>' + esc(w.note) + '</p>' : '') +
            (c ? ['wind', 'cloud', 'rain'].map(function (k) { return '<span class="tag ' + (c[k] ? 'g' : 'r') + '">' + k.charAt(0).toUpperCase() + k.slice(1) + (c[k] ? ' right' : ' wrong') + '</span>'; }).join('') : '') + '<div><button data-del="' + w.k + '">Delete</button></div></div>';
        }).join('') + '<button id="hcopy">Copy all my walks</button><p class="note">Your walks are kept only on this device. Copy them somewhere safe now and then.</p>';
    }
    el.innerHTML = html;
    if (how) {
      $('hx').onclick = function () { how = false; drawWalks(); };
      $('hf').onsubmit = function (e) {
        e.preventDefault(); var date = $('hd').value, hr = $('hh').value, fail = function (s) { $('he').textContent = s; $('he').hidden = false; };
        if (date + 'T' + hr > now().slice(0, 13)) return fail("That time hasn't happened yet.");
        var s = get('seen:' + hill.id, {})[date], x = s && s.h[hr];
        var w = { k: Date.now(), id: hill.id, name: hill.name, date: date, hour: hr, wind: +$('hw').value, cloud: $('hc').value, rain: $('hr').value, inv: $('hi').checked, note: $('hn').value.trim(), f: x ? { t: s.t, W: x[0], gust: x[1], T: x[2], clear: x[3], rain: x[4], snow: x[5], inv: x[6] } : null };
        var next = walks.concat(w); put('walks', next);
        if (get('walks', []).length !== next.length) return fail("Couldn't save it. The phone's storage for this app is full or turned off.");
        walks = next; how = false; drawWalks(); if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
      };
    }
    el.querySelectorAll('[data-del]').forEach(function (b) { b.onclick = function () { if (!confirm('Delete this walk?')) return; walks = walks.filter(function (w) { return w.k !== +b.dataset.del; }); put('walks', walks); drawWalks(); }; });
    if ($('hcopy')) $('hcopy').onclick = function () {
      var b = this, t = walks.map(function (w) { return w.name + ', ' + longDay(w.date) + ' ' + w.hour + ':00\nForecast' + (w.f ? ' (fetched ' + now(w.f.t).replace('T', ' ') + ')' : '') + ': ' + said(w.f) + '\nFound: ' + found(w) + (w.note ? '\nNotes: ' + w.note : ''); }).join('\n\n');
      navigator.clipboard.writeText(t).then(function () { b.textContent = 'Copied'; }, function () { b.textContent = "Couldn't copy"; });
    };
  }
  $('q').oninput = function () {
    var q = plain(this.value.trim()), ul = $('results'); ul.innerHTML = ''; ul.hidden = !q; if (!q) return;
    var hit = hills.filter(function (h) { return plain(h.name + ' ' + h.area).indexOf(q) >= 0; })
      .sort(function (a, b) { return (a.kind === 'Corbett') - (b.kind === 'Corbett') || (plain(b.name).indexOf(q) === 0) - (plain(a.name).indexOf(q) === 0) || (plain(b.name).indexOf(q) >= 0) - (plain(a.name).indexOf(q) >= 0) || b.m - a.m; }).slice(0, 25);
    hit.forEach(function (h) { var li = document.createElement('li'); li.innerHTML = '<button>' + h.name + ' <small>' + (h.kind === 'Corbett' ? 'Corbett, ' : '') + h.m + ' m, ' + h.area + '</small></button>'; li.firstChild.onclick = function () { pick(h); }; ul.appendChild(li); });
    if (!hit.length) ul.innerHTML = '<li style="padding:10px 12px">No Munro by that name.</li>';
  };
  document.addEventListener('click', function (e) { if (!e.target.closest('.pick')) $('results').hidden = true; });

  // ---------- inversions ----------
  var inv = null, invDay = 0, all = null, allBusy = null;
  // One forecast for the whole country, shared by the Best areas and Inversions screens.
  function country() {
    if (all && Date.now() - all.t < 3600000) return Promise.resolve(all);
    if (!allBusy) allBusy = api(cells().map(function (c) { return c[0]; }), 7, false).then(function (r) { all = { t: Date.now(), recs: r, exact: {} }; return all; }).finally(function () { allBusy = null; });
    return allBusy;
  }
  function openHill(id, date, time) {
    pick(byId[id]); sel = time; var h = hill;
    var go = function () { day = Math.max(0, build(data, h.m).map(function (q) { return q.date; }).indexOf(date)); sel = time; draw(); };
    if (data) go(); else load(h, 1e9).then(function (r) { if (h !== hill) return; data = r; go(); }, function () {});
  }
  function cells() {
    var c = {}; munros.forEach(function (h) { var k = Math.floor(h.lat / .25) + '_' + Math.floor(h.lon / .45); (c[k] = c[k] || []).push(h); });
    return Object.keys(c).map(function (k) { c[k].sort(function (a, b) { return b.m - a.m; }); return c[k]; });
  }
  function rank(recs) {
    var out = {}, seen = [];
    cells().forEach(function (group, g) {
      var rec = recs[g]; if (!rec) return;
      group.forEach(function (h) {
        build(rec, h.m).forEach(function (d) {
          var best = null;
          d.hours.forEach(function (x) { if (x.light && (!best || x.inv.score > best.inv.score)) best = x; });
          if (!best) return;
          if (seen.indexOf(d.date) < 0) seen.push(d.date);
          (out[d.date] = out[d.date] || []).push({ id: h.id, g: g, s: best.inv.score, t: best.time, top: best.inv.top, rise: best.inv.rise, W: best.W, clear: best.clear });
        });
      });
    });
    return seen.sort().map(function (d) { return { date: d, list: out[d].sort(function (a, b) { return b.s - a.s || b.clear - a.clear; }) }; });
  }
  function loadInv() {
    inv = inv || get('inv2', null); drawInv();
    if (inv && Date.now() - inv.t < 2 * 3600000) return;
    country().then(function (r) {
      inv = { t: r.t, days: rank(r.recs).slice(0, 4).map(function (d) { return { date: d.date, list: d.list.slice(0, 200) }; }) };
      put('inv2', inv); if (tab === 'inv') banner(''); drawInv();
    }).catch(function () { if (tab === 'inv' && inv) banner(offline() + ' Showing the list saved ' + ago(inv.t) + '.'); drawInv(true); });
  }
  function drawInv(failed) {
    var el = $('inv'), days = inv ? inv.days.filter(function (d) { return d.date >= now().slice(0, 10); }) : [];
    if (!days.length) { el.innerHTML = '<h1>Cloud inversions</h1><p>' + (failed ? sorry() : 'Checking all ' + munros.length + ' Munros…') + '</p>' + (failed ? '<button id="iagain">Try again</button>' : ''); if ($('iagain')) $('iagain').onclick = loadInv; return; }
    invDay = Math.min(invDay, days.length - 1); var d = days[invDay], per = {}, list = d.list.filter(function (p) { per[p.g] = (per[p.g] || 0) + 1; return per[p.g] <= 2; }).slice(0, 12), best = list[0].s;
    el.innerHTML = '<h1>Best places for a cloud inversion</h1><div class="days">' + days.map(function (q, i) { return dayTab(q.date, i, i === invDay, Calc.invLabel(q.list[0].s)); }).join('') + '</div>' +
      (best < .15 ? '<div class="window sn"><b>No inversions</b>You need still, settled weather with cloud or fog trapped in the glens.' + (best < .05 ? '' : ' These are the nearest to it.') + '</div>' : '<p>Ranked across every Munro, up to two from each area.</p>') +
      (best < .05 ? '' : '<ul class="places">' + list.filter(function (p) { return p.s >= .05; }).slice(0, best < .15 ? 4 : 12).map(function (p) {
        var h = byId[p.id], l = Calc.invLabel(p.s);
        return '<li class="row"><div class="head ' + SOLID[l] + '"><h3><a href="' + h.url + '" target="_blank" rel="noopener">' + h.name + '</a></h3><span>' + l + '</span></div><p>' + h.m + ' m, ' + h.area + '</p><p>Best around ' + hh(p.t) + '. ' + (p.top === null ? 'Damp glens, mist may form' : 'Cloud top about ' + p.top + ' m, ' + (h.m - p.top) + ' m below the summit') + '. ' + (p.rise >= .5 ? p.rise + '° warmer air above. ' : '') + 'Summit wind ' + Math.round(p.W) + ' mph.</p><button data-id="' + d.list.indexOf(p) + '">Full forecast for ' + h.name.replace(/ \(.*\)$/, '') + '</button></li>';
      }).join('') + '</ul>') + '<p class="note">' + (best < .05 ? '' : 'Hill names open the route on Walkhighlands. ') + 'Forecasts often miss fog in narrow glens, so treat this as a guide. Checked ' + ago(inv.t) + '.</p>';
    el.querySelectorAll('.days button').forEach(function (b) { b.onclick = function () { invDay = +b.dataset.i; drawInv(); }; });
    el.querySelectorAll('.places button').forEach(function (b) { b.onclick = function () { var p = d.list[+b.dataset.id]; openHill(p.id, d.date, p.t); }; });
  }

  // ---------- best areas, day by day ----------
  var wk = null, wkDay = -1;
  // Each area goes by its best hill, the same as its label and its colour on the map. Ties go to the area with more good hills.
  // exact holds forecasts fetched for a hill's own spot; the rest use the nearest of the country-wide points.
  function own() { return [hill.id].concat(saved.filter(function (i) { return i !== hill.id; })).map(function (i) { return byId[i]; }).filter(Boolean); }
  function score(d) {
    var o = Calc.dayOut(d.hours.filter(function (x) { return x.light; }), limit);
    if (o) { o.s = +o.s.toFixed(3); ['W', 'gust', 'feels'].forEach(function (k) { o[k] = Math.round(o[k]); }); o.rain = +o.rain.toFixed(2);
      d.hours.forEach(function (x) { if (x.light && x.inv.score >= .15 && x.inv.score > (o.i || 0)) { o.i = +x.inv.score.toFixed(2); o.it = x.time; } }); }
    return o;
  }
  function rankAreas(recs, exact) {
    var by = {};
    cells().forEach(function (group, g) {
      if (recs[g]) group.forEach(function (h) {
        build(exact[h.id] || recs[g], h.m).forEach(function (d) {
          var o = score(d); if (o) { o.id = h.id; (by[d.date] = by[d.date] || []).push(o); }
        });
      });
    });
    return Object.keys(by).sort().map(function (date) {
      var areas = {}, mine = {};
      by[date].sort(function (a, b) { return b.s - a.s; }).forEach(function (o) { var n = byId[o.id].area; (areas[n] = areas[n] || []).push(o); mine[o.id] = Object.assign({}, o, { id: undefined }); });
      own().forEach(function (h) {
        if (h.kind === 'Munro' || !exact[h.id]) return;
        build(exact[h.id], h.m).forEach(function (q) { var o = q.date === date && score(q); if (o) mine[h.id] = Object.assign(o, { id: undefined }); });
      });
      return { date: date, mine: mine, areas: Object.keys(areas).map(function (n) { var top = areas[n].slice(0, 3); return { name: n, top: top, s: top.reduce(function (t, o) { return t + o.s; }, 0) / top.length }; }).sort(function (a, b) { return b.top[0].s - a.top[0].s || b.s - a.s; }) };
    });
  }
  function loadWk() {
    if (mode === 'rise') return loadRise();
    wk = wk || get('best5', null); drawWk();
    if (wk && wk.limit === limit && Date.now() - wk.t < 3600000 && wk.days.length && own().every(function (h) { return wk.days.some(function (d) { return d.mine[h.id]; }); })) return;
    country().then(function (r) {
      var lim = limit, rough = rankAreas(r.recs, r.exact), want = [hill.id].concat(saved);
      // Re-check the hills we are about to recommend with their own forecasts, so they match their Hill screen.
      for (var n = 0; n < 16; n++) rough.forEach(function (d) { var a = d.areas[n >> 1], o = a && a.top[n % 2]; if (o) want.push(o.id); });
      want = want.filter(function (id, k) { return want.indexOf(id) === k && !r.exact[id]; }).slice(0, Math.max(0, 40 - Object.keys(r.exact).length));
      if (!want.length) return { t: r.t, limit: lim, days: rough };
      return api(want.map(function (id) { return byId[id]; }), 7, false).then(function (x) {
        [].concat(x).forEach(function (rec, k) { r.exact[want[k]] = rec; }); return { t: r.t, limit: lim, days: rankAreas(r.recs, r.exact) };
      }, function () { return { t: r.t, limit: lim, days: rough }; });
    }).then(function (res) {
      if (res.limit !== limit) return;
      wk = res; put('best5', wk); if (mode !== 'walk') return; if (tab === 'wk') banner(''); freshWk();
    }).catch(function () { if (mode !== 'walk') return; if (tab === 'wk' && wk) banner(offline() + ' Showing the list saved ' + ago(wk.t) + '.'); freshWk(true); });
  }
  // A small map of where is better and worse. Every Munro colours the ground nearest to it, out to about 22 km,
  // with its area's rating, so the map always agrees with the list below it.
  var STEPS = Calc.BANDS.map(function (b, i) { return [b[0], ['#1f6b22', '#6fb34f', '#f9d13e', '#f08a1d', '#d23a28', '#7a0f12'][i], b[1]]; });
  var shade = function (s) { return STEPS.filter(function (q) { return s >= q[0]; })[0][1]; };
  var spots = null, spot = null, REACH = 22 / 111.2 * COAST.ky;
  function ground() {
    if (spots) return spots;
    var p = munros.map(function (h) { return { h: h, x: (h.lon - COAST.west) * COAST.kx, y: (COAST.north - h.lat) * COAST.ky }; });
    p.forEach(function (a) {
      var c = []; for (var i = 0; i < 24; i++) c.push([a.x + REACH * Math.cos(i * Math.PI / 12), a.y + REACH * Math.sin(i * Math.PI / 12)]);
      p.forEach(function (b) { // trim to the side nearer this hill
        var dx = b.x - a.x, dy = b.y - a.y; if (b === a || dx * dx + dy * dy > 4 * REACH * REACH || !(dx || dy)) return;
        var m = (b.x * b.x + b.y * b.y - a.x * a.x - a.y * a.y) / 2, f = function (q) { return m - q[0] * dx - q[1] * dy; }, o = [];
        c.forEach(function (q, k) { var n = c[(k + 1) % c.length], u = f(q), v = f(n); if (u >= 0) o.push(q); if ((u >= 0) !== (v >= 0)) { var t = u / (u - v); o.push([q[0] + (n[0] - q[0]) * t, q[1] + (n[1] - q[1]) * t]); } });
        c = o;
      });
      a.d = c.length ? 'M' + c.map(function (q) { return q[0].toFixed(1) + ' ' + q[1].toFixed(1); }).join('L') + 'Z' : '';
    });
    return spots = p;
  }
  // rate gives a hill's score, tops are the hills marked 1, 2 and 3, info is the box for the place last tapped.
  function miniMap(rate, tops, info) {
    var p = ground(); mapTops = tops; mapRate = rate;
    var fill = {}; p.forEach(function (a) { var s = rate(a.h); if (s === undefined) return; var c = shade(s); fill[c] = (fill[c] || '') + a.d; });
    var pic = '<div class="zoomer"><svg role="img" aria-label="Map of the Highlands coloured by how good each area is that day. The best areas are listed below."><clipPath id="land"><path d="' + COAST.d + '"/></clipPath><path class="land" d="' + COAST.d + '"/><g clip-path="url(#land)">' +
      Object.keys(fill).map(function (c) { return '<path d="' + fill[c] + '" fill="' + c + '" stroke="' + c + '" stroke-width="1.5"/>'; }).join('') + '</g><path class="edge" d="' + COAST.d + '"/><g id="pins"></g></svg><div class="zoom"><button id="zin" aria-label="Zoom in">+</button><button id="zout" aria-label="Zoom out">\u2212</button><button id="zall">Whole map</button></div></div>';
    return '<div class="mini">' + pic + '<div class="key">' + STEPS.map(function (q) { return '<span><i style="background:' + q[1] + '"></i>' + q[2] + '</span>'; }).join('') + '</div></div><div class="spot" aria-live="polite">' + info + '</div>';
  }
  var wetWord = function (o) { return o.rain < .3 ? 'Dry' : o.rain.toFixed(1) + ' mm ' + (o.snow ? 'snow' : 'rain'); };
  var invLine = function (o) { return o.i ? '<p class="inv"><b>Cloud inversion ' + Calc.invLabel(o.i).toLowerCase() + '</b>, best around ' + hh(o.it) + '</p>' : ''; };
  function areaInfo(d) {
    var a = spot && d.areas.filter(function (q) { return q.name === spot; })[0], o = a && a.top[0];
    return o ? '<b>' + a.name + '</b><br>' + Calc.outLabel(o.s) + '. ' + o.W + ' mph wind, gusts ' + o.gust + '. ' + wetWord(o) + '. Clear top ' + o.clear + '%.' + invLine(o) + '<button data-id="' + o.id + '" data-t="' + o.from + '">Full forecast for ' + byId[o.id].name.replace(/ \(.*\)$/, '') + '</button>' : '';
  }
  // Zoom: mv is the middle of the view and how far in it is. Pins and names are redrawn so they stay the same size on screen.
  var mv = { x: COAST.w / 2, y: COAST.h / 2, z: 1 }, ZMAX = 24, PINS = 2, mapTops = [], mapRate = null, lastScroll = 0, lastTap = null;
  var TOWNS = [['Inverness', 57.478, -4.225, 'end', 1], ['Fort William', 56.817, -5.112, 'end', 1], ['Aberdeen', 57.149, -2.1, 'end', 1], ['Glasgow', 55.861, -4.25, 'start', 1], ['Ullapool', 57.895, -5.16, 'end', 1], ['Perth', 56.396, -3.437, 'start', 1],
    ['Aviemore', 57.195, -3.825, 'end', 2], ['Braemar', 57.006, -3.398, 'start', 2], ['Pitlochry', 56.704, -3.73, 'start', 2], ['Portree', 57.413, -6.194, 'end', 2], ['Kyle of Lochalsh', 57.283, -5.714, 'end', 2], ['Crianlarich', 56.393, -4.618, 'start', 2], ['Oban', 56.415, -5.472, 'end', 2], ['Lairg', 58.022, -4.4, 'start', 2], ['Callander', 56.244, -4.215, 'start', 2],
    ['Glencoe', 56.683, -5.102, 'end', 3], ['Kinlochewe', 57.604, -5.303, 'start', 3], ['Torridon', 57.546, -5.512, 'end', 3], ['Dalwhinnie', 56.935, -4.246, 'end', 3], ['Fort Augustus', 57.145, -4.681, 'start', 3], ['Killin', 56.468, -4.318, 'start', 3], ['Ballater', 57.05, -3.041, 'start', 3], ['Shiel Bridge', 57.209, -5.421, 'end', 3], ['Mallaig', 57.006, -5.829, 'end', 3], ['Tyndrum', 56.436, -4.712, 'end', 3], ['Durness', 58.569, -4.746, 'start', 3], ['Tongue', 58.477, -4.418, 'start', 3], ['Newtonmore', 57.064, -4.12, 'end', 3], ['Tomintoul', 57.253, -3.378, 'start', 3], ['Sligachan', 57.29, -6.171, 'start', 5], ['Arrochar', 56.203, -4.745, 'end', 3], ['Aberfeldy', 56.62, -3.866, 'start', 3]];
  var mapSvg = function () { return document.querySelector('.mini svg'); };
  function mapBox() { // what the screen shows: size in pixels, and map units per pixel
    var r = mapSvg().getBoundingClientRect(), w = r.width || 343, h = r.height || w * COAST.h / COAST.w, u = Math.max(COAST.w / w, COAST.h / h) / mv.z;
    return { l: r.left, t: r.top, w: w, h: h, u: u, x: mv.x - w * u / 2, y: mv.y - h * u / 2 };
  }
  function zoomTo(z, px, py) { // keeps the point under the finger or mouse where it is
    var b = mapBox(); if (px === undefined) { px = b.w / 2; py = b.h / 2; }
    var x = b.x + px * b.u, y = b.y + py * b.u; mv.z = Math.max(1, Math.min(ZMAX, z)); b = mapBox();
    mv.x = x - (px - b.w / 2) * b.u; mv.y = y - (py - b.h / 2) * b.u; paintPins();
  }
  function paintPins() {
    var svg = mapSvg(); if (!svg) return;
    var b = mapBox(), keep = function (v, half, full) { return half * 2 >= full ? full / 2 : Math.max(half, Math.min(full - half, v)); };
    mv.x = keep(mv.x, b.w * b.u / 2, COAST.w); mv.y = keep(mv.y, b.h * b.u / 2, COAST.h); b = mapBox();
    svg.setAttribute('viewBox', [b.x, b.y, b.w * b.u, b.h * b.u].join(' ')); svg.setAttribute('class', mv.z > 1 ? 'in' : '');
    $('zall').hidden = mv.z === 1; $('zout').disabled = mv.z === 1; $('zin').disabled = mv.z >= ZMAX;
    var big = b.w > 600 ? 15 : 11, small = b.w > 600 ? 14 : 12.5, s = '', taken = [[b.w - 56, 0, b.w, 106]].concat(mv.z > 1 ? [[0, 0, 128, 56]] : []), hit = [];
    var at = function (lat, lon) { return [((lon - COAST.west) * COAST.kx - b.x) / b.u, ((COAST.north - lat) * COAST.ky - b.y) / b.u]; }, seen = function (p) { return p[0] > -5 && p[1] > -5 && p[0] < b.w + 5 && p[1] < b.h + 25; };
    var free = function (r) { return !taken.some(function (t) { return r[0] < t[2] && r[2] > t[0] && r[1] < t[3] && r[3] > t[1]; }); };
    var f = function (n) { return n.toFixed(1); };
    var top = mapTops, near = mv.z >= PINS;
    var list = near ? munros.filter(function (h) { return top.indexOf(h.id) < 0; }).sort(function (a, c) { return c.m - a.m; }) : [];
    var shown = top.map(function (id) { return byId[id]; }).concat(list).map(function (h) { return { h: h, p: at(h.lat, h.lon), n: top.indexOf(h.id) + 1 }; }).filter(function (q) { return seen(q.p); });
    shown.forEach(function (q) { taken.push(q.n ? [q.p[0] - 12, q.p[1] - 12, q.p[0] + 12, q.p[1] + 12] : [q.p[0] - 7, q.p[1] - 21, q.p[0] + 7, q.p[1]]); });
    TOWNS.forEach(function (t) {
      var p = at(t[1], t[2]); if (mv.z < t[4] || !seen(p)) return; var w = t[0].length * big * .56 + 8, r = t[3] === 'end' ? [p[0] - w, p[1] - 8, p[0] + 4, p[1] + 8] : [p[0] - 4, p[1] - 8, p[0] + w, p[1] + 8];
      if (t[4] > 1 && !free(r)) return; taken.push(r);
      s += '<circle cx="' + f(p[0]) + '" cy="' + f(p[1]) + '" r="3" fill="#23281f" stroke="#fff" stroke-width="1.5"/><text class="town" font-size="' + big + '" x="' + f(p[0] + (t[3] === 'end' ? -6 : 6)) + '" y="' + f(p[1] + big * .34) + '" text-anchor="' + t[3] + '">' + t[0] + '</text>';
    });
    var names = '', pins = '';
    shown.forEach(function (q) {
      var n = q.h.name.replace(/ \(.*\)$/, ''), x = q.p[0], y = q.p[1], cy = q.n ? y : y - 14;
      if (near) {
        hit.push({ h: q.h, x: x, y: cy });
        if (mv.z >= 3) { var w = n.length * small * .54 + 4, off = q.n ? 14 : 9, R = [x + off, cy - 8, x + off + w, cy + 8], L = [x - off - w, cy - 8, x - off, cy + 8], r = free(R) && R[2] < b.w ? R : free(L) && L[0] > 0 ? L : null; if (r) { taken.push(r); names += '<text class="hill" font-size="' + small + '" x="' + f(r === R ? x + off : x - off) + '" y="' + f(cy + 4.5) + '" text-anchor="' + (r === R ? 'start' : 'end') + '">' + n + '</text>'; } }
      }
      var mark = q.n ? '<circle cx="' + f(x) + '" cy="' + f(y) + '" r="11" fill="#fff" stroke="#23281f" stroke-width="2"/><text class="num" x="' + f(x) + '" y="' + f(y + 6) + '">' + q.n + '</text>'
        : '<path d="M' + f(x) + ' ' + f(y) + 'c-1.500 -5 -6 -8 -6 -13.500a6 6 0 0 1 12 0c0 5.500 -4.500 8.500 -6 13.500Z" fill="#fff" stroke="#23281f" stroke-width="1.600"/><circle cx="' + f(x) + '" cy="' + f(y - 13.5) + '" r="2" fill="#23281f"/>';
      pins = (near ? '<a href="' + q.h.url + '" target="_blank" rel="noopener" tabindex="-1"><title>' + n + ', ' + q.h.m + ' m' + (mapRate(q.h) === undefined ? '' : ', ' + STEPS.filter(function (k) { return mapRate(q.h) >= k[0]; })[0][2].toLowerCase()) + '</title>' + mark + '</a>' : mark) + pins;
    });
    $('pins').setAttribute('transform', 'translate(' + b.x + ' ' + b.y + ') scale(' + b.u + ')'); $('pins').innerHTML = s + names + pins; svg.hits = hit;
  }
  // New figures that arrive while fingers are on the map wait until they lift, or the map would be swapped out mid-pinch.
  var held = false, waiting = null;
  function freshWk(failed) { if (held) waiting = { failed: failed }; else drawWk(failed); }
  ['touchend', 'touchcancel'].forEach(function (n) { window.addEventListener(n, function (e) { if (e.touches.length || !held) return; held = false; var w = waiting; waiting = null; if (w) setTimeout(function () { if (tab === 'wk') freshWk(w.failed); if (tab === 'av') drawAv(); }, 400); }); });
  function bindMap(failed) {
    var svg = mapSvg(), down = {}, moved = false, queued = false, later = function () { if (!queued) { queued = true; requestAnimationFrame(function () { queued = false; paintPins(); }); } };
    var pts = function () { return Object.keys(down).map(function (k) { return down[k]; }); };
    paintPins();
    $('zin').onclick = function () { zoomTo(mv.z * 2); }; $('zout').onclick = function () { zoomTo(mv.z / 2); }; $('zall').onclick = function () { zoomTo(1); };
    svg.addEventListener('touchstart', function (e) { held = true; if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
    svg.addEventListener('touchmove', function (e) { if (e.touches.length > 1 && e.cancelable) e.preventDefault(); }, { passive: false });
    svg.addEventListener('dragstart', function (e) { e.preventDefault(); });
    svg.onpointerdown = function (e) { if (e.button) return; if (e.isPrimary) down = {}; if (!pts().length) moved = false; down[e.pointerId] = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY }; };
    svg.onpointermove = function (e) {
      var p = down[e.pointerId]; if (!p) return; var all = pts(), b = mapBox();
      if (all.length === 1) {
        if (!moved && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < 7) return;
        if (!moved) { moved = true; try { svg.setPointerCapture(e.pointerId); } catch (x) {} }
        if (mv.z > 1) { mv.x -= (e.clientX - p.x) * b.u; mv.y -= (e.clientY - p.y) * b.u; later(); }
        p.x = e.clientX; p.y = e.clientY;
      } else if (all.length === 2) {
        moved = true; var gap = function () { return Math.hypot(all[0].x - all[1].x, all[0].y - all[1].y) || 1; }, mid = function (k) { return (all[0][k] + all[1][k]) / 2; };
        var g = gap(), mx0 = mid('x'), my0 = mid('y'); p.x = e.clientX; p.y = e.clientY;
        mv.x -= (mid('x') - mx0) * b.u; mv.y -= (mid('y') - my0) * b.u; zoomTo(mv.z * gap() / g, mid('x') - b.l, mid('y') - b.t);
      }
    };
    svg.onpointerup = svg.onpointercancel = function (e) { delete down[e.pointerId]; };
    svg.onpointerleave = function (e) { if (e.pointerType === 'mouse' && !moved) delete down[e.pointerId]; };
    // The wheel zooms, but not while it is busy scrolling the page past the map.
    svg.addEventListener('wheel', function (e) {
      if (!e.ctrlKey && Date.now() - lastScroll < 400 || mv.z === 1 && e.deltaY > 0 && !e.ctrlKey) return;
      e.preventDefault(); var b = mapBox(); zoomTo(mv.z * Math.pow(2, -Math.max(-100, Math.min(100, e.deltaY * (e.deltaMode ? 33 : 1))) / (e.ctrlKey ? 60 : 200)), e.clientX - b.l, e.clientY - b.t);
    }, { passive: false });
    svg.onclick = function (e) {
      e.preventDefault(); if (moved) { moved = false; return; }
      var b = mapBox(), px = e.clientX - b.l, py = e.clientY - b.t, hill1 = null, far = 20;
      (svg.hits || []).forEach(function (q) { var g = Math.hypot(q.x - px, q.y - py); if (g < far) { far = g; hill1 = q.h; } });
      if (hill1) { window.open(hill1.url, '_blank', 'noopener'); return; }
      if (lastTap && Date.now() - lastTap.t < 350 && Math.hypot(lastTap.x - px, lastTap.y - py) < 30) { lastTap = null; zoomTo(mv.z * 2, px, py); return; }
      lastTap = { t: Date.now(), x: px, y: py };
      var x = b.x + px * b.u, y = b.y + py * b.u, near = null, m = REACH * REACH;
      ground().forEach(function (a) { var q = (a.x - x) * (a.x - x) + (a.y - y) * (a.y - y); if (q < m) { m = q; near = a.h; } });
      if (mode === 'rise') riseSpot = near && near.id; else spot = near && near.area; drawWk(failed);
    };
  }
  window.addEventListener('scroll', function () { lastScroll = Date.now(); }, { passive: true });
  window.addEventListener('resize', function () { if (tab === 'wk') paintPins(); if (tab === 'av') AvMap.resize(); });
  // ---------- best sunrise ----------
  var mode = 'walk', rise = null, riseDay = 0, riseSpot = null, riseAll = false;
  var modes = function () { return '<h1 class="sr">Best areas</h1><div class="seg modes" role="group" aria-label="Best for">' + [['walk', 'Best walking'], ['rise', 'Best sunrise']].map(function (m) { return '<button data-m="' + m[0] + '" class="' + (m[0] === mode ? 'on' : '') + '" aria-pressed="' + (m[0] === mode) + '">' + m[1] + '</button>'; }).join('') + '</div>'; };
  function bindModes() { document.querySelectorAll('.modes button').forEach(function (b) { b.onclick = function () { mode = b.dataset.m; banner(''); loadWk(); }; }); }
  // Every Munro's sunrise for every day. Hills with their own forecast use it, the rest the nearest country-wide point.
  function rateRise(recs, exact) {
    var by = {};
    cells().forEach(function (group, g) {
      if (recs[g]) group.forEach(function (h) {
        var r = exact[h.id] || recs[g];
        r.daily.time.forEach(function (date, k) {
          var up = r.daily.sunrise[k], i = r.hourly.time.indexOf(up.slice(0, 13) + ':00'), o = i < 0 ? null : Calc.sunrise(r.hourly, i, h.m, +up.slice(14, 16) / 60); if (!o) return;
          (by[date] = by[date] || []).push({ id: h.id, up: hh(up), down: hh(r.daily.sunset[k]), q: +o.q.toFixed(3), sky: o.sky, W: Math.round(o.W), gust: Math.round(o.gust), rain: +o.rain.toFixed(2), snow: o.snow, clear: o.clear, feels: Math.round(o.feels), inv: +o.inv.toFixed(2) });
        });
      });
    });
    return Object.keys(by).sort().map(function (date) { return { date: date, list: by[date] }; });
  }
  // Best first for his wind limit, then the best Munro of each area.
  function sortRise(d) {
    var seen = {}, all = d.list.map(function (o) { return Object.assign({ s: Calc.windy(o.q, o.W, o.gust, limit) }, o); }).sort(function (a, b) { return b.s - a.s; });
    return { all: all, best: all.filter(function (o) { var n = byId[o.id].area; if (seen[n]) return false; return seen[n] = true; }) };
  }
  function loadRise() {
    rise = rise || get('rise2', null); drawRise();
    if (rise && Date.now() - rise.t < 3600000) return;
    country().then(function (r) {
      var rough = rateRise(r.recs, r.exact), want = [];
      // Re-check the ones about to be recommended with their own forecasts, so they match their Hill screen.
      rough.forEach(function (d) { sortRise(d).best.slice(0, 4).forEach(function (o) { if (want.indexOf(o.id) < 0 && !r.exact[o.id]) want.push(o.id); }); });
      if (!want.length) return { t: r.t, days: rough };
      return api(want.map(function (id) { return byId[id]; }), 7, false).then(function (x) { [].concat(x).forEach(function (rec, k) { r.exact[want[k]] = rec; }); return { t: r.t, days: rateRise(r.recs, r.exact) }; }, function () { return { t: r.t, days: rough }; });
    }).then(function (res) { rise = res; put('rise2', rise); if (tab === 'wk' && mode === 'rise') { banner(''); freshWk(); } })
      .catch(function () { if (tab !== 'wk' || mode !== 'rise') return; if (rise) banner(offline() + ' Showing the list saved ' + ago(rise.t) + '.'); drawRise(true); });
  }
  function drawRise(failed) {
    var el = $('wk'), n = now(), days = rise ? rise.days.filter(function (d) { return d.date + 'T' + d.list[0].up > n; }) : [];
    if (!days.length) { el.innerHTML = modes() + '<p>' + (failed ? sorry() : 'Checking all ' + munros.length + ' Munros…') + '</p>' + (failed ? '<button id="wagain">Try again</button>' : ''); bindModes(); if ($('wagain')) $('wagain').onclick = loadRise; return; }
    if (riseDay >= days.length) riseDay = 0;
    var short = function (id) { return byId[id].name.replace(/ \(.*\)$/, ''); }, link = function (id) { return '<a href="' + byId[id].url + '" target="_blank" rel="noopener">' + short(id) + '</a>'; };
    var sorted = days.map(sortRise), d = days[riseDay], S = sorted[riseDay], top = S.best[0], by = {}, r0 = Calc.outLabel(top.s), dayName = new Date(d.date + 'T12:00').toLocaleDateString('en-GB', { weekday: 'long' });
    S.all.forEach(function (o) { by[o.id] = o; });
    var times = function (o) { return 'Sunrise ' + o.up + ', sunset ' + o.down; }, invs = function (o) { return o.inv >= .15 ? '<p class="inv"><b>Cloud inversion ' + Calc.invLabel(o.inv).toLowerCase() + '</b> at sunrise</p>' : ''; };
    var facts = function (o) { return strip([[o.W + ' mph', 'gusts ' + o.gust, windLevel(o.W, o.gust)], o.rain < .1 ? ['Dry', 'at sunrise', 'g'] : [o.rain.toFixed(1) + ' mm', o.snow ? 'snow' : 'rain', o.rain < 1 ? 'a' : 'r'], [o.clear + '%', 'clear top', level(100 - o.clear, 40, 70)], [deg(o.feels), 'feels like', level(-o.feels, 4, 11)]]); };
    var full = function (o) { return '<button data-id="' + o.id + '" data-t="' + d.date + 'T' + o.up.slice(0, 2) + ':00">Full forecast for ' + short(o.id) + '</button>'; }, p = riseSpot && by[riseSpot];
    el.classList.toggle('isfar', far(d.date));
    var info = p ? '<b>' + link(p.id) + '</b><br>' + Calc.outLabel(p.s) + '. ' + times(p) + '. ' + p.sky + '. ' + p.W + ' mph wind, gusts ' + p.gust + '. Clear top ' + p.clear + '%.' + invs(p) + full(p) : '';
    el.innerHTML = modes() + '<div class="days">' + days.map(function (q, i) { return dayTab(q.date, i, i === riseDay, Calc.outLabel(sorted[i].best[0].s)); }).join('') + '</div>' +
      '<div class="window ' + SOLID[r0] + '"><b>' + (isBad(r0) ? 'Poor sunrise' : short(top.id)) + '</b>' + (isBad(r0) ? 'Nowhere looks good on ' + dayName + '. The least bad is ' + short(top.id) + '. ' : (r0 === 'Iffy' ? 'Could be okay on ' : 'Best sunrise on ') + dayName + '. ') + times(top) + '.' + rough(d.date) + '</div>' +
      miniMap(function (h) { return by[h.id] && by[h.id].s; }, S.best.slice(0, 3).map(function (o) { return o.id; }), info) +
      '<div class="limit"><label for="rlim">Most summit wind I\'d walk in</label><select id="rlim">' + [15, 20, 25, 30, 35, 40].map(function (v) { return '<option value="' + v + '"' + (v === limit ? ' selected' : '') + '>' + v + ' mph</option>'; }).join('') + '</select></div>' + windWarn() +
      '<h2>Best Munro in each area</h2><ul class="places">' + S.best.slice(0, 8).map(function (o, i) { var l = Calc.outLabel(o.s); return '<li class="row"><div class="head ' + SOLID[l] + '"><h3>' + (i + 1) + '. ' + link(o.id) + '</h3><span>' + l + '</span></div><p>' + byId[o.id].m + ' m, ' + byId[o.id].area + '</p><p><b>' + times(o) + '</b>. ' + o.sky + '.</p>' + avLine(o.id, d.date) + invs(o) + facts(o) + full(o) + '</li>'; }).join('') + '</ul>' +
      '<button id="rall" aria-expanded="' + riseAll + '">' + (riseAll ? 'Hide the full list' : 'Rating for every Munro') + '</button>' +
      (riseAll ? '<div class="scroll"><table class="every"><thead><tr><th>Munro</th><th>Sunrise</th><th>Sunset</th><th>Inversion</th><th>Rating</th></tr></thead><tbody>' + S.all.map(function (o) { var l = Calc.outLabel(o.s); return '<tr><td>' + link(o.id) + '</td><td>' + o.up + '</td><td>' + o.down + '</td><td>' + (o.inv >= .15 ? Calc.invLabel(o.inv) : '') + '</td><td class="' + SOLID[l] + '">' + l + '</td></tr>'; }).join('') + '</tbody></table></div>' : '') +
      '<p class="note">Checked ' + ago(rise.t) + '.' + '</p>';
    bindModes(); bindMap(failed);
    el.querySelectorAll('.days button').forEach(function (b) { b.onclick = function () { riseDay = +b.dataset.i; drawRise(failed); }; });
    el.querySelectorAll('.places button, .spot button').forEach(function (b) { b.onclick = function () { openHill(b.dataset.id, d.date, b.dataset.t); }; });
    $('rall').onclick = function () { riseAll = !riseAll; drawRise(failed); };
    $('rlim').onchange = function () { limit = +this.value; put('limit', limit); drawRise(failed); };
  }
  function drawWk(failed) {
    if (mode === 'rise') return drawRise(failed);
    var el = $('wk'), days = wk ? wk.days.filter(function (d) { return d.date >= now().slice(0, 10); }) : [];
    var title = modes();
    if (!days.length) { el.innerHTML = title + '<p>' + (failed ? sorry() : 'Checking all ' + munros.length + ' Munros…') + '</p>' + (failed ? '<button id="wagain">Try again</button>' : ''); bindModes(); if ($('wagain')) $('wagain').onclick = loadWk; return; }
    var name = function (d) { return new Date(d.date + 'T12:00').toLocaleDateString('en-GB', { weekday: 'long' }); }, short = function (id) { return byId[id].name.replace(/ \(.*\)$/, ''); };
    var at = wkDay < 0 || wkDay >= days.length ? 0 : wkDay, d = days[at], best = d.areas[0];
    var facts = function (o) { return '<p>Best from ' + hh(o.from) + ' to ' + hourAfter(o.to) + '</p>' + strip([[Math.round(o.W) + ' mph', 'gusts ' + Math.round(o.gust), windLevel(o.W, o.gust)], o.rain < .3 ? ['Dry', o.rain < .05 ? 'all through' : 'or nearly', 'g'] : [o.rain.toFixed(1) + ' mm', o.snow ? 'snow' : 'rain', o.rain < 1.5 ? 'a' : 'r'], [o.clear + '%', 'clear top', level(100 - o.clear, 40, 70)], [deg(o.feels), 'feels like', level(-o.feels, 4, 11)]]); };
    var row = function (o, head, sub) { var l = Calc.outLabel(o.s); return '<li class="row"><div class="head ' + SOLID[l] + '"><h3>' + head + '</h3><span>' + l + '<small>for a ' + wk.limit + ' mph limit</small></span></div><p>' + sub + '</p>' + avLine(o.id, d.date) + invLine(o) + facts(o) + '<button data-id="' + o.id + '" data-t="' + o.from + '">Full forecast for ' + short(o.id) + '</button></li>'; };
    var route = function (id, m) { return '<a href="' + byId[id].url + '" target="_blank" rel="noopener">' + short(id) + '</a>' + (m ? ' ' + byId[id].m + '\u00a0m' : ''); };
    var mine = [hill.id].concat(saved.filter(function (i) { return i !== hill.id; })).filter(function (i) { return d.mine[i]; });
    // The best any area manages that day, shown on each day's tab.
    var rate = function (q) { return Calc.outLabel(Math.max.apply(null, q.areas.map(function (a) { return a.top[0].s; }))); };
    // The next day that beats this one: the soonest good day, or the soonest Fair one if this day is worse than that.
    var r0 = rate(d), later = days.slice(at + 1), next = isGood(r0) ? null : later.filter(function (q) { return isGood(rate(q)); })[0] || (r0 !== 'Fair' ? later.filter(function (q) { return rate(q) === 'Fair'; })[0] : null);
    var better = next ? ' ' + name(next) + (far(next.date) ? ' might be better, but it is too far off to count on.' : ' looks better.') : '', b0 = best.top[0];
    var lead = '<div class="window ' + SOLID[r0] + '">' + (isBad(r0) ? '<b>' + (b0.W > wk.limit ? 'Too windy' : 'Bad weather') + ' on the tops</b>Nowhere is good on ' + name(d) + '. The least bad is ' + best.name + ', with ' + b0.W + ' mph wind gusting ' + b0.gust + '. Take a low walk instead.'
      : '<b>' + best.name + '</b>' + (isGood(r0) ? 'Best area on ' : r0 === 'Iffy' ? 'Could be okay on ' : 'Best of a mixed day on ') + name(d) + '.' + (r0 === 'Iffy' && b0.W > wk.limit ? ' ' + b0.W + ' mph is over your limit.' : '')) + better + rough(d.date) + '</div>';
    el.classList.toggle('isfar', far(d.date));
    var areaS = {}; d.areas.forEach(function (a) { areaS[a.name] = a.top[0].s; });
    el.innerHTML = title + '<div class="days">' + days.map(function (q, i) { return dayTab(q.date, i, i === at, rate(q)); }).join('') + '</div>' + lead + miniMap(function (h) { return areaS[h.area]; }, d.areas.slice(0, 3).map(function (a) { return a.top[0].id; }), areaInfo(d)) +
      '<div class="limit"><label for="wlim">Most summit wind I\'d walk in</label><select id="wlim">' + [15, 20, 25, 30, 35, 40].map(function (v) { return '<option value="' + v + '"' + (v === limit ? ' selected' : '') + '>' + v + ' mph</option>'; }).join('') + '</select></div>' + windWarn() +
      '<h2>Areas, best first</h2><ul class="places">' + d.areas.slice(0, 8).map(function (a, i) { return row(a.top[0], (i + 1) + '. ' + a.name, a.top.map(function (o) { return route(o.id, true); }).join(', ')); }).join('') + '</ul>' +
      (!mine.length ? '' : '<h2>' + (mine.length > 1 ? 'Your hills' : 'Your hill') + ' that day</h2><ul class="places">' + mine.map(function (i) { return row(Object.assign({}, d.mine[i], { id: i }), route(i), byId[i].area); }).join('') + '</ul>') +
      '<p class="note">Covers every Munro and nothing smaller. Times and figures are for the first one named in each area. Hill names open the route on Walkhighlands. Ratings are for the weather only. Avalanche hazard shows where there is a forecast, and no line does not mean no risk. Checked ' + ago(wk.t) + (wk.limit === limit ? '' : ', using a ' + wk.limit + ' mph wind limit') + '.' + '</p>';
    el.querySelectorAll('.days button').forEach(function (b) { b.onclick = function () { wkDay = +b.dataset.i; drawWk(failed); }; });
    bindModes(); bindMap(failed);
    el.querySelectorAll('.places button, .spot button').forEach(function (b) { b.onclick = function () { openHill(b.dataset.id, d.date, b.dataset.t); }; });
    $('wlim').onchange = function () { limit = +this.value; put('limit', limit); loadWk(); };
  }

  // ---------- avalanches ----------
  // One forecast per area per day, out at about 5pm for 6pm that night to 6pm the next. Kept by date, so an old one is never shown for a new day.
  var av = get('av', null), avBusy = null, avFail = false, avDay = null;
  var addDays = function (date, n) { return new Date(Date.parse(date + 'T12:00Z') + n * 864e5).toISOString().slice(0, 10); };
  var dayName = function (date) { var t = now().slice(0, 10); return date === t ? 'today' : date === addDays(t, 1) ? 'tomorrow' : new Date(date + 'T12:00').toLocaleDateString('en-GB', { weekday: 'long' }); };
  function loadAv() {
    var t = now().slice(0, 10), dates = [t, addDays(t, 1)], had = av ? av.days : {};
    var full = av && Aval.AREAS.every(function (a) { return dates.every(function (q) { return had[q] && had[q][a.n]; }); });
    if (avBusy || av && Date.now() - av.t < (full ? 60 : 10) * 60000 && had[t]) return;
    avBusy = Promise.all(dates.map(function (q) {
      var stop = new AbortController(), timer = setTimeout(function () { stop.abort(); }, 20000);
      return fetch('https://static.avalanche.report/eaws_bulletins/' + q + '/' + q + '-GB.json', { cache: 'no-cache', signal: stop.signal }).then(function (r) {
        if (r.status === 404) return {}; if (!r.ok) throw new Error('avalanche ' + r.status); return r.json().then(function (j) { return Aval.read(j, q); });
      }).finally(function () { clearTimeout(timer); });
    })).then(function (r) { av = { t: Date.now(), days: {} }; dates.forEach(function (q, i) { av.days[q] = r[i]; }); put('av', av); avFail = false; }, function () { avFail = true; })
      .then(function () { avBusy = null; if (tab === 'hill' && data) draw(); if (tab === 'av') { if (held) waiting = {}; else drawAv(); } if (tab === 'wk' && (mode === 'rise' ? rise : wk)) freshWk(); });
  }
  var sais = function (a, words) { return '<a href="https://www.sais.gov.uk/' + a.slug + '/" target="_blank" rel="noopener">' + words + '</a>'; };
  var avRec = function (area, date) { return av && av.days[date] && av.days[date][area.n] || null; };
  var until = function (rec) { var d = rec.to.slice(0, 10), h = +rec.to.slice(11, 13); return (now() > rec.to ? 'Ran out at ' : 'Lasts until ') + (h % 12 || 12) + (h < 12 ? 'am ' : 'pm ') + dayName(d) + '.'; };
  // Eight slices, north at the top, coloured by the hazard on slopes facing that way.
  function roseSvg(v, m) {
    var pt = function (deg, r) { return (50 + r * Math.sin(deg * Math.PI / 180)).toFixed(1) + ' ' + (50 - r * Math.cos(deg * Math.PI / 180)).toFixed(1); };
    return '<figure class="rose"><svg viewBox="0 0 100 100" role="img" aria-label="' + Aval.ASP.map(function (a, i) { return a + ' ' + Aval.LEVELS[v[i]].toLowerCase(); }).join(', ') + '">' +
      v.map(function (l, i) { return '<path class="v' + l + '" d="M50 50L' + pt(i * 45 - 22.5, 36) + 'A36 36 0 0 1 ' + pt(i * 45 + 22.5, 36) + 'Z"/>'; }).join('') + '<text x="50" y="11">N</text><text x="93" y="54">E</text><text x="50" y="98">S</text><text x="7" y="54">W</text></svg><figcaption>' + (m ? 'Slopes up to ' + m + '\u00a0m, by the way they face' : 'By the way the slope faces') + '</figcaption></figure>';
  }
  function avBody(rec, area, m) {
    return '<div class="avb"><div><p>' + Aval.MEANS[rec.l] + '</p>' + (rec.p.length ? '<ul>' + rec.p.map(function (x) { return '<li><b>' + Aval.problem(x) + '</b>: ' + Aval.where(x) + '</li>'; }).join('') + '</ul>' : '') +
      '<p>' + until(rec) + ' ' + sais(area, 'Full ' + area.name + ' report') + '</p></div>' + roseSvg(Aval.rose(rec, m || 9999), m) + '</div>';
  }
  // Out of season the service stops for the summer. Say so once, and leave the hill screens alone.
  var avOff = function () { var m = +now().slice(5, 7); return av && m >= 5 && m <= 11 && Object.keys(av.days).every(function (q) { return !Object.keys(av.days[q]).length; }); };
  // Everything known about one hill on one day. title is what goes in the coloured bar.
  function avHill(h, date, title) {
    var f = Aval.find(h.lat, h.lon), a = f.area, rec = avRec(a, date), t = now().slice(0, 10), box = function (l, right, body) { return '<div class="avh"><div class="head v' + l + '"><h3>' + title + '</h3><span>' + right + '</span></div>' + body + '</div>'; };
    var why = !av ? (avFail ? "Can't get the avalanche forecast. Check " + sais(a, 'the ' + a.name + ' report') + ' yourself before you go.' : 'Getting the avalanche forecast…')
      : date > addDays(t, 1) ? 'The forecast for ' + dayName(date) + ' comes out at about 5pm the day before.'
      : date > t ? 'The forecast for tomorrow comes out at about 5pm today.' : 'No forecast has been issued for ' + dayName(date) + '.';
    if (!f.inside) {
      return box(0, 'No forecast', '<p>No avalanche forecast covers this hill, so judge the snow for yourself. The nearest area is ' + a.name + ', ' + (f.km < 1 ? 'less than 1' : Math.round(f.km)) + ' km away' + (rec ? ', where the hazard is <b>' + Aval.LEVELS[rec.l].toLowerCase() + '</b>. It could be better or worse here.' : '.') + ' ' + (rec ? '' : why + ' ') + sais(a, a.name + ' report') + '</p>');
    }
    if (rec) return box(rec.l, Aval.LEVELS[rec.l], avBody(rec, a, h.m));
    var last = [addDays(t, 1), t].filter(function (q) { return q < date && avRec(a, q); })[0];
    return box(0, 'Not out yet'.replace(/.*/, function (s) { return !av ? (avFail ? 'Not available' : 'Checking') : date > t ? s : 'No forecast'; }), '<p>' + why + (last ? ' For ' + dayName(last) + ' it is <b>' + Aval.LEVELS[avRec(a, last).l].toLowerCase() + '</b>.' : '') + (!av && avFail ? '' : ' ' + sais(a, a.name + ' report')) + '</p>');
  }
  // One line for the lists, only where a forecast covers the hill and that day.
  function avLine(id, date) {
    var h = byId[id], f = Aval.find(h.lat, h.lon), rec = f.inside && avRec(f.area, date);
    return rec && rec.l ? '<p class="avl"><i class="v' + rec.l + '"></i><b>' + Aval.LEVELS[rec.l] + ' avalanche hazard</b>, ' + f.area.name + '</p>' : '';
  }
  // A plain warning inside the big coloured verdict, so a good weather day is never read as a safe one.
  function avWarn(h, date, dark) {
    var f = Aval.find(h.lat, h.lon), rec = f.inside && avRec(f.area, date);
    return rec && rec.l >= 2 ? '<p class="rough">' + (dark ? '' : 'That is only the weather. ') + 'Avalanche hazard is ' + Aval.LEVELS[rec.l].toLowerCase() + '.</p>' : '';
  }
  function avMap(date) {
    var X = function (p) { return ((p[0] - COAST.west) * COAST.kx).toFixed(1) + ' ' + ((COAST.north - p[1]) * COAST.ky).toFixed(1); };
    var AT = { 2: [676, 455, 'start'], 3: [420, 612, 'end'], 4: [385, 668, 'end'], 5: [765, 545, 'start'], 6: [466, 505, 'end'], 7: [470, 340, 'start'] };
    return '<svg class="avmap" viewBox="200 215 760 510" role="img" aria-label="Map of the six avalanche forecast areas"><path class="land" d="' + COAST.d + '"/>' + Aval.AREAS.map(function (a) {
      var rec = avRec(a, date); return '<path class="edge v' + (rec ? rec.l : 0) + '" d="' + a.rings.map(function (r) { return 'M' + r.map(X).join('L') + 'Z'; }).join('') + '"/>';
    }).join('') + Aval.AREAS.map(function (a) { var q = AT[a.n], rec = avRec(a, date); return '<text x="' + q[0] + '" y="' + q[1] + '" text-anchor="' + q[2] + '">' + a.name.replace('Northern', 'N').replace('Southern', 'S') + '<tspan x="' + q[0] + '" dy="25">' + (rec ? Aval.LEVELS[rec.l] : 'No forecast') + '</tspan></text>'; }).join('') +
      own().map(function (h) { var q = X([h.lon, h.lat]).split(' '); return '<circle cx="' + q[0] + '" cy="' + q[1] + '" r="7"/>'; }).join('') + '</svg>';
  }
  function drawAv() {
    var el = $('av'), t = now().slice(0, 10), next = addDays(t, 1), has = function (q) { return av && av.days[q] && Object.keys(av.days[q]).length > 0; };
    if (avDay !== t && avDay !== next) avDay = null;
    var date = avDay || (has(next) && (now().slice(11) >= '16:00' || !has(t)) ? next : t), short = function (h) { return h.name.replace(/ \(.*\)$/, ''); };
    var head = '<h1>Avalanche hazard</h1><div class="seg avd" role="group" aria-label="Day">' + [t, next].map(function (q) { return '<button data-d="' + q + '" class="' + (q === date ? 'on' : '') + '" aria-pressed="' + (q === date) + '">' + (q === t ? 'Today' : 'Tomorrow') + ', ' + new Date(q + 'T12:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' }) + '</button>'; }).join('') + '</div>';
    var body = !has(date) ? '<p>' + (!av ? (avFail ? "Can't get the avalanche forecasts. Check your connection and try again." : 'Getting the avalanche forecasts…') : avOff() ? 'The avalanche service has stopped for the summer. Forecasts start again in December.' : date === next ? 'Tomorrow\u2019s forecasts come out at about 5pm today.' : 'No avalanche forecasts have been issued for today.') + ' <a href="https://www.sais.gov.uk/" target="_blank" rel="noopener">SAIS website</a></p>' + (avFail ? '<button id="avagain">Try again</button>' : '') : avMap(date) + '<div class="key avk">' + [1, 2, 3, 4, 5].map(function (l) { return '<span><i class="v' + l + '"></i>' + Aval.LEVELS[l] + '</span>'; }).join('') + '</div><p class="note">Zoom in to see the forecast on the ground, by height and which way it faces. Ground with no colour is below the forecast height or outside the six areas. It is a guide, not a check of each slope.</p>';
    if (av && !avOff()) {
      body += '<h2>Your hills</h2>' + own().map(function (h) { return '<div class="avrow">' + avHill(h, date, short(h) + ', ' + h.m + ' m') + '<button data-id="' + h.id + '">Weather for ' + short(h) + '</button></div>'; }).join('') + '<p class="note">These are the hill you looked at last and the ones you have saved. To add one, find it on the Hill screen and press Save this hill.</p>';
      if (has(date)) body += '<h2>All six areas</h2>' + Aval.AREAS.map(function (a) { return { a: a, r: avRec(a, date) }; }).sort(function (x, y) { return (y.r ? y.r.l : -1) - (x.r ? x.r.l : -1); }).map(function (q) { return '<div class="avrow"><div class="head v' + (q.r ? q.r.l : 0) + '"><h3>' + q.a.name + '</h3><span>' + (q.r ? Aval.LEVELS[q.r.l] : 'No forecast') + '</span></div>' + (q.r ? avBody(q.r, q.a) : '<p>' + sais(q.a, q.a.name + ' report') + '</p>') + '</div>'; }).join('');
    }
    el.innerHTML = head + body + '<p class="note">Forecasts by the <a href="https://www.sais.gov.uk/" target="_blank" rel="noopener">Scottish Avalanche Information Service</a>, through <a href="https://avalanche.report/" target="_blank" rel="noopener">avalanche.report</a>. They cover six areas, not every Munro. Read the full report before you go: it says more than this page.' + (av ? ' Checked ' + ago(av.t) + '.' : '') + '</p>';
    var slot = el.querySelector('.avmap');
    if (slot) {
      var recs = {}; Aval.AREAS.forEach(function (a) { recs[a.n] = avRec(a, date); });
      AvMap.show({ slot: slot, recs: recs, hills: munros, own: own().map(function (h) { return h.id; }), held: function () { held = true; } }).catch(function () {});
    }
    if (avFail && av) banner("Can't check for a newer avalanche forecast. Showing the one saved " + ago(av.t) + '.'); else if (tab === 'av') banner('');
    el.querySelectorAll('.avd button').forEach(function (b) { b.onclick = function () { avDay = b.dataset.d; drawAv(); }; });
    el.querySelectorAll('.avrow button').forEach(function (b) { b.onclick = function () { openHill(b.dataset.id, date); }; });
    if ($('avagain')) $('avagain').onclick = function () { this.textContent = 'Trying…'; loadAv(); };
  }

  // ---------- snow gates ----------
  // A new picture is fetched first and swapped in when it arrives. The camera site sends an empty picture while a camera
  // is uploading and is slow with several requests at once, so each site is asked for one at a time, with up to four tries.
  var gateRun = 0;
  function gatePics() {
    var run = ++gateRun, figs = [].slice.call(document.querySelectorAll('#gates figure')), sites = {};
    figs.forEach(function (f) { var h = f.dataset.img.split('/')[2]; (sites[h] = sites[h] || []).push({ f: f, tries: 0 }); });
    Object.keys(sites).forEach(function (h) {
      var line = sites[h], next = function () {
        var q = line.shift(); if (!q || run !== gateRun || tab !== 'gates' || document.hidden) return;
        var f = q.f, pic = new Image(), old = f.querySelector('img'), msg = f.querySelector('.gmsg'), over = false;
        var end = function (ok) {
          if (over) return; over = true; clearTimeout(limit); q.tries++;
          if (ok) { pic.alt = f.dataset.alt; old.replaceWith(pic); f.classList.remove('late'); msg.hidden = true; next(); return; }
          pic.onload = pic.onerror = null; pic.src = '';
          if (q.tries < 4) { line.push(q); setTimeout(next, line.length > 1 ? 300 : 3000); return; }
          f.classList.add('late'); msg.hidden = false; msg.textContent = old.getAttribute('src') ? "Can't get a newer picture. This is the last one." : "Can't get this picture just now. It will try again in a minute."; next();
        };
        var limit = setTimeout(function () { end(false); }, 12000);
        pic.onload = function () { end(true); }; pic.onerror = function () { end(false); };
        pic.src = f.dataset.img + '?t=' + Date.now();
      };
      next();
    });
  }
  function drawGates() {
    var link = function (u, t) { return '<a href="' + u + '" target="_blank" rel="noopener">' + t + '</a>'; };
    if (!document.querySelector('#gates figure')) $('gates').innerHTML = '<h1>Snow gate cameras</h1><p>Check the time printed on each picture. An old time means the camera has stopped.</p>'
      + Gates.ROADS.map(function (r) {
        return '<h2>' + r.road + ' ' + esc(r.name) + '</h2><div class="cams">' + r.cams.map(function (c) {
          var by = Gates.BY[c.by];
          return '<figure data-img="' + c.img + '" data-alt="' + esc(c.n + '. ' + c.d) + '"><div class="pic"><img alt=""></div><p class="gmsg">Getting the picture\u2026</p><figcaption><b>' + esc(c.n) + '</b><span>' + esc(c.d) + '. ' + link(by.u, esc(by.n)) + '</span></figcaption></figure>';
        }).join('') + '</div>';
      }).join('')
      + '<h2>Other hill roads</h2><p>Traffic Scotland has cameras on the A9 at Drumochter, A82 at Altnafeadh (Glen Coe), A87 at Cluanie, A835 at Aultguish and A83 at the Rest and Be Thankful. Its pictures can only be seen on its own site.</p><p>' + link('https://www.traffic.gov.scot/traffic-information/traffic-cameras', 'Traffic Scotland cameras') + '</p><p>' + link('https://www.traffic.gov.scot/', 'Which gates are open or closed') + ': tick Snow Gates on the Traffic Scotland map.</p>'
      + '<p class="note">The Snow Gate Cameras are paid for by local community councils. ' + link(Gates.BY[0].u, 'You can donate on their site') + '. Glenshee north and south pictures are copyright Perth &amp; Kinross Council.</p>';
    gatePics();
  }
  setInterval(function () { if (tab === 'gates' && !document.hidden) gatePics(); }, 60000);

  // ---------- start ----------
  function show(t) {
    tab = t; banner(''); ['hill', 'here', 'wk', 'inv', 'av', 'gates'].forEach(function (x) { $(x).hidden = x !== t; });
    document.querySelectorAll('nav button').forEach(function (b) { b.className = b.dataset.tab === t ? 'on' : ''; });
    if (t === 'inv') loadInv(); if (t === 'here') loadHere(); if (t === 'wk') loadWk(); if (t === 'av') drawAv(); if (t === 'gates') drawGates(); loadAv();
  }
  document.querySelectorAll('nav button').forEach(function (b) { b.onclick = function () { show(b.dataset.tab); if (b.dataset.tab === 'hill') refresh(); }; });
  $('gohere').onclick = function () { show('here'); scrollTo(0, 0); };
  function keepSaved() { saved.reduce(function (p, id) { return p.then(function () { return load(byId[id], 3600000).catch(function () {}); }); }, Promise.resolve()); }
  // A refresh comes back to the same screen, day and place on the page. Opening the app afresh starts on Hill.
  window.addEventListener('pagehide', function () {
    try { sessionStorage.setItem('at', JSON.stringify({ tab: tab, day: day, sel: sel, mode: mode, riseDay: riseDay, mv: mv, wkDay: wkDay, invDay: invDay, avDay: avDay, y: window.scrollY })); } catch (e) {}
  });
  var at = null; try { at = JSON.parse(sessionStorage.getItem('at')); } catch (e) {}
  if (at) { day = at.day; sel = at.sel; wkDay = at.wkDay; mv = at.mv || mv; mode = at.mode || mode; riseDay = at.riseDay || 0; invDay = at.invDay; avDay = at.avDay || null; }
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  ['wk', 'best', 'best2', 'best3', 'rise', 'inv'].forEach(function (k) { localStorage.removeItem(k); }); // from older versions
  Object.keys(localStorage).forEach(function (k) { if (k.indexOf('map:') === 0) localStorage.removeItem(k); });
  drawWalks(); show(at && $(at.tab) ? at.tab : 'hill'); if (tab === 'hill') refresh(); if (at) scrollTo(0, at.y);
  keepSaved();
  window.addEventListener('online', function () { if (tab === 'hill') refresh(); else show(tab); keepSaved(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && tab === 'here') loadHere(); if (!document.hidden && tab === 'gates') gatePics(); if (!document.hidden) loadAv(); if (!document.hidden && tab === 'hill') { refresh(); keepSaved(); } });
  // ---------- updates ----------
  // Asks the web which version is newest. Never reloads by itself, so nothing half-typed is lost.
  var checked = 0;
  function checkUpdate() {
    checked = Date.now();
    return fetch('sw.js?now=' + checked, { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); }).then(function (t) {
      var newer = +t.match(/app-v(\d+)/)[1] > VERSION; $('update').hidden = !newer; return newer;
    });
  }
  var quiet = function () { if (Date.now() - checked > 600000) checkUpdate().catch(function () {}); };
  $('ver').textContent = 'Version ' + VERSION + '.';
  $('upgo').onclick = function () { this.textContent = 'Updating…'; location.reload(); };
  $('upcheck').onclick = function () {
    var b = this; b.textContent = 'Checking…';
    checkUpdate().then(function (n) { b.textContent = n ? 'New version ready' : 'Up to date'; if (n) scrollTo(0, 0); }, function () { b.textContent = "Can't check, no connection"; }).then(function () { setTimeout(function () { b.textContent = 'Check for updates'; }, 4000); });
  };
  document.addEventListener('visibilitychange', function () { if (!document.hidden) quiet(); });
  window.addEventListener('online', quiet); quiet();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
})();
