(function () {
  var VERSION = 8;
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
  var saved = get('saved', []).filter(function (x) { return byId[x]; });
  var hill = byId[get('hill', '')] || hills[0], limit = get('limit', 25), day = 0, sel = null, tab = 'hill', data = null;

  var plain = function (s) { return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '').toLowerCase(); };
  var ft = function (m) { return Math.round(m * 3.28084).toLocaleString('en-GB'); };
  var now = function (t) { return (t ? new Date(t) : new Date()).toLocaleString('sv-SE', { timeZone: 'Europe/London' }).replace(' ', 'T').slice(0, 16); };
  var hh = function (t) { return t.slice(11, 16); };
  var hourAfter = function (t) { return ('0' + (+t.slice(11, 13) + 1) % 24).slice(-2) + ':00'; };
  var dayName = function (d, i) { return i === 0 && d === now().slice(0, 10) ? 'Today' : new Date(d + 'T12:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' }); };
  var compass = function (d) { return d === null || d === undefined ? '' : ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(d / 45) % 8]; };
  var ago = function (t) { var m = Math.round((Date.now() - t) / 60000); return m < 2 ? 'just now' : m < 60 ? m + ' minutes ago' : m < 2880 ? Math.round(m / 60) + (m < 90 ? ' hour ago' : ' hours ago') : Math.round(m / 1440) + ' days ago'; };
  var deg = function (t) { return (Math.round(t) || 0) + '°'; };
  var windWarn = function () { return limit < 35 ? '' : '<p class="warn">' + limit + ' mph is a high limit. Walking is hard work in that, and gusts can knock you off your feet. The ratings here assume you are happy with it.</p>'; };
  function banner(s) { $('banner').hidden = !s; $('banner').textContent = s || ''; }

  // ---------- forecast data ----------
  var SURF = ['precipitation', 'precipitation_probability', 'cloud_cover_low', 'visibility', 'wind_speed_10m', 'wind_gusts_10m'];
  function api(points, days, dir) {
    var vars = SURF.slice();
    Calc.LEVELS.forEach(function (p) {
      ['temperature', 'relative_humidity', 'wind_speed', 'geopotential_height'].concat(dir ? ['wind_direction'] : []).forEach(function (n) { vars.push(n + '_' + p + 'hPa'); });
    });
    var j = function (k) { return points.map(function (p) { return p[k]; }).join(','); };
    var stop = new AbortController(), timer = setTimeout(function () { stop.abort(); }, 25000);
    return fetch('https://api.open-meteo.com/v1/forecast?latitude=' + j('lat') + '&longitude=' + j('lon') + '&hourly=' + vars.join(',') +
      '&daily=sunrise,sunset&models=ukmo_seamless&wind_speed_unit=mph&timezone=Europe%2FLondon&forecast_days=' + days, { signal: stop.signal })
      .then(function (r) { if (!r.ok) throw new Error('forecast ' + r.status); return r.json(); })
      .finally(function () { clearTimeout(timer); });
  }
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
      banner(data ? 'No connection. Showing the forecast saved ' + ago(data.t) + '.' : ''); draw(true);
    });
  }
  function chips() {
    $('saved').innerHTML = '';
    saved.forEach(function (id) { var b = document.createElement('button'); b.textContent = byId[id].name.replace(/ \(.*\)$/, ''); b.className = byId[id] === hill ? 'on' : ''; b.onclick = function () { pick(byId[id]); }; $('saved').appendChild(b); });
  }
  function cut(x) {
    var Y = function (z) { return 226 - z / 1500 * 210; }, t = hill.m, s = '';
    s += '<path d="M0 230 L0 ' + Y(140) + ' L60 ' + Y(t * .28) + ' L105 ' + Y(t * .5) + ' L138 ' + Y(t * .72) + ' L160 ' + Y(t * .8) + ' L196 ' + Y(t) + ' L222 ' + Y(t * .82) + ' L262 ' + Y(t * .55) + ' L300 ' + Y(t * .42) + ' L372 ' + Y(t * .2) + ' L520 ' + Y(60) + ' L520 230Z" fill="var(--hill)"/>';
    x.bands.forEach(function (b) { var a = Y(Math.min(b[1], 1500)), c = Y(b[0]); if (c > a) s += '<rect x="0" y="' + a + '" width="520" height="' + (c - a) + '" fill="var(--cloud)" opacity=".62"/>'; });
    if (x.freeze !== null && x.freeze < 1500) { var f = Y(x.freeze); s += '<line x1="0" x2="520" y1="' + f + '" y2="' + f + '" stroke="var(--ice)" stroke-width="2" stroke-dasharray="7 5"/><text x="8" y="' + Math.max(14, f - 5) + '" style="fill:var(--ice);font-weight:600">Freezing level ' + x.freeze + ' m</text>'; }
    var row = function (p, n) { var y = Y(p.z); return '<g transform="translate(306 ' + (y - 13) + ')"><rect width="208" height="27" rx="4" fill="var(--card)"/><text x="8" y="19">' + n + ': ' + deg(p.T) + ', ' + Math.round(p.W) + ' mph</text></g>'; };
    s += row({ z: Math.max(t, 0), T: x.T, W: x.W }, 'Summit') + row(x.mid, 'Halfway') + row({ z: Math.min(x.start.z, 110), T: x.start.T, W: x.start.W }, 'Start');
    s += '<circle cx="196" cy="' + Y(t) + '" r="4" fill="var(--bad)"/>';
    return '<svg class="cut" viewBox="0 0 520 230" role="img" aria-label="Cloud, freezing level and wind up the hill">' + s + '</svg>';
  }
  function cloudWords(x) {
    var on = x.bands.filter(function (b) { return b[0] <= hill.m && b[1] >= hill.m - 25; })[0], under = x.bands.filter(function (b) { return b[1] < hill.m - 25; }).pop(), over = x.bands.filter(function (b) { return b[0] > hill.m; })[0];
    if (on) return on[0] < 100 ? 'Cloud from the glens to the top.' : 'Cloud base about ' + on[0] + ' m, so the summit is in it.';
    if (under) return 'Cloud below you, with its top about ' + under[1] + ' m.';
    return over ? 'Cloud base about ' + over[0] + ' m, above the summit.' : 'Little or no low cloud expected.';
  }
  function draw(failed) {
    chips(); var el = $('forecast'), isSaved = saved.indexOf(hill.id) >= 0;
    var head = '<div class="top"><div><h1>' + hill.name + '</h1><div class="note">' + hill.kind + ', ' + hill.m + ' m (' + ft(hill.m) + ' ft). ' + hill.area + '. <a href="' + hill.url + '" target="_blank" rel="noopener">Routes on Walkhighlands</a></div></div><div class="two"><button id="how">How was it?</button><button id="save" aria-pressed="' + isSaved + '">' + (isSaved ? 'Saved' : 'Save') + '</button></div></div>';
    var bind = function () { $('how').onclick = function () { how = true; drawWalks(); $('walks').scrollIntoView({ block: 'start' }); }; $('save').onclick = function () { saved = isSaved ? saved.filter(function (i) { return i !== hill.id; }) : saved.concat(hill.id); put('saved', saved); draw(failed); }; };
    var days = data ? build(data, hill.m) : [];
    if (!days.length) { el.innerHTML = head + '<p>' + (failed ? "Can't get the forecast. Check your connection and try again." : 'Getting the forecast…') + '</p>' + (failed ? '<button id="again">Try again</button>' : ''); bind(); if ($('again')) $('again').onclick = refresh; return; }
    day = Math.min(day, days.length - 1); var d = days[day], light = d.hours.filter(function (x) { return x.light; });
    var w = Calc.bestWindow(light, limit), x = d.hours.filter(function (y) { return y.time === sel; })[0] || (w ? w.hours[0] : d.hours[0]);
    var wear = Calc.layers(w ? w.hours : d.hours), win = '';
    if (w) {
      var a = w.hours, max = function (f) { return Math.round(Math.max.apply(null, a.map(f))); }, span = hh(a[0].time) + ' to ' + hourAfter(a[a.length - 1].time);
      var detail = 'Summit wind up to ' + max(function (y) { return y.W; }) + ' mph, gusts ' + max(function (y) { return y.gust; }) + '. Feels like ' + deg(Math.min.apply(null, a.map(function (y) { return y.feels; }))) + '. Clear summit chance up to ' + max(function (y) { return y.clear; }) + '%.';
      win = '<div class="window ' + w.kind + '"><b>' + (w.kind === 'none' ? 'No good window' : span) + '</b>' + (w.kind === 'clear' ? 'Best window: dry, with a fair chance of a clear top. ' : w.kind === 'dry' ? 'Best window: dry, but the top may be in cloud. ' : 'Least bad is ' + span + '. ') + detail + '</div>';
    } else win = '<div class="window none"><b>No daylight left today</b></div>';
    var cl = function (v, g, r) { return v <= g ? 'g' : v <= r ? 'a' : 'r'; };
    el.innerHTML = head + '<div class="days">' + days.map(function (q, i) { return '<button data-i="' + i + '" class="' + (i === day ? 'on' : '') + '">' + dayName(q.date, i) + '</button>'; }).join('') + '</div>' + win +
      '<div class="limit"><label for="lim">Most summit wind I\'d walk in</label><select id="lim">' + [15, 20, 25, 30, 35, 40].map(function (v) { return '<option value="' + v + '"' + (v === limit ? ' selected' : '') + '>' + v + ' mph</option>'; }).join('') + '</select></div>' + windWarn() +
      '<h2>Up the hill at ' + hh(x.time) + '</h2>' + cut(x) + '<p>' + cloudWords(x) + ' Clear summit chance ' + x.clear + '%. Cloud inversion: ' + Calc.invLabel(x.inv.score).toLowerCase() + '.</p>' +
      '<h2>Hour by hour at the summit</h2><div class="scroll"><table><thead><tr><th>Time</th><th>Wind (gust) mph</th><th>Temp</th><th>Feels</th><th>Rain/snow</th><th>Clear top</th></tr></thead><tbody>' +
      d.hours.map(function (y) { return '<tr data-t="' + y.time + '" class="' + (y === x ? 'sel ' : '') + (y.light ? '' : 'dark') + '"><td><button aria-label="Show ' + hh(y.time) + '">' + hh(y.time) + '</button></td><td class="' + cl(y.W, limit * .7, limit) + '">' + compass(y.D) + ' ' + Math.round(y.W) + ' (' + Math.round(y.gust) + ')</td><td>' + deg(y.T) + '</td><td>' + deg(y.feels) + '</td><td class="' + cl(y.rain, .1, 1) + '">' + (y.rain < .05 ? 'Dry' : y.rain.toFixed(1) + ' mm' + (y.snow ? ' snow' : '')) + (y.prob === null || y.prob === undefined ? '' : ' ' + y.prob + '%') + '</td><td class="' + cl(100 - y.clear, 40, 70) + '">' + y.clear + '%</td></tr>'; }).join('') + '</tbody></table></div>' +
      '<h2>What to wear</h2>' + (wear.icy ? '<p class="warn">Below freezing at the top. Expect ice or hard snow, and take an ice axe and crampons if there is snow lying and you know how to use them.</p>' : '') +
      '<div class="wear">' + [['Setting off, feels like ' + deg(wear.start), wear.off], ['On the summit, feels like ' + deg(wear.cold), wear.top], ['In the bag', wear.bag]].map(function (g) { return '<div><h3>' + g[0] + '</h3><ul>' + g[1].map(function (i) { return '<li>' + i + '</li>'; }).join('') + '</ul></div>'; }).join('') + '</div>' +
      '<p class="note">Sunrise ' + hh(d.up) + ', sunset ' + hh(d.down) + '. Forecast fetched ' + ago(data.t) + '.' + (day > 1 ? ' More than two days out, so treat times and cloud as rough.' : '') + '</p>';
    bind();
    el.querySelectorAll('.days button').forEach(function (b) { b.onclick = function () { day = +b.dataset.i; sel = null; draw(); }; });
    el.querySelectorAll('tbody tr').forEach(function (r) { r.onclick = function () { sel = r.dataset.t; draw(); }; });
    $('lim').onchange = function () { limit = +this.value; put('limit', limit); draw(); };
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
      .sort(function (a, b) { return (plain(b.name).indexOf(q) === 0) - (plain(a.name).indexOf(q) === 0) || (plain(b.name).indexOf(q) >= 0) - (plain(a.name).indexOf(q) >= 0) || b.m - a.m; }).slice(0, 25);
    hit.forEach(function (h) { var li = document.createElement('li'); li.innerHTML = '<button>' + h.name + ' <small>' + h.m + ' m, ' + h.area + '</small></button>'; li.firstChild.onclick = function () { pick(h); }; ul.appendChild(li); });
    if (!hit.length) ul.innerHTML = '<li style="padding:10px 12px">No Munro or Corbett by that name.</li>';
  };
  document.addEventListener('click', function (e) { if (!e.target.closest('.pick')) $('results').hidden = true; });

  // ---------- inversions ----------
  var inv = null, invDay = 0, all = null, allBusy = null;
  // One forecast for the whole country, shared by the Weekend and Inversions screens.
  function country() {
    if (all && Date.now() - all.t < 3600000) return Promise.resolve(all);
    if (!allBusy) allBusy = api(cells().map(function (c) { return c[0]; }), 7, false).then(function (r) { all = { t: Date.now(), recs: r }; return all; }).finally(function () { allBusy = null; });
    return allBusy;
  }
  function openHill(id, date, time) {
    pick(byId[id]); sel = time; var h = hill;
    var go = function () { day = Math.max(0, build(data, h.m).map(function (q) { return q.date; }).indexOf(date)); sel = time; draw(); };
    if (data) go(); else load(h, 1e9).then(function (r) { if (h !== hill) return; data = r; go(); }, function () {});
  }
  function cells() {
    var c = {}; hills.forEach(function (h) { var k = Math.floor(h.lat / .25) + '_' + Math.floor(h.lon / .45); (c[k] = c[k] || []).push(h); });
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
    inv = inv || get('inv', null); drawInv();
    if (inv && Date.now() - inv.t < 2 * 3600000) return;
    country().then(function (r) {
      inv = { t: r.t, days: rank(r.recs).slice(0, 4).map(function (d) { return { date: d.date, list: d.list.slice(0, 200) }; }) };
      put('inv', inv); if (tab === 'inv') banner(''); drawInv();
    }).catch(function () { if (tab === 'inv' && inv) banner('No connection. Showing the list saved ' + ago(inv.t) + '.'); drawInv(true); });
  }
  function drawInv(failed) {
    var el = $('inv'), days = inv ? inv.days.filter(function (d) { return d.date >= now().slice(0, 10); }) : [];
    if (!days.length) { el.innerHTML = '<h1>Cloud inversions</h1><p>' + (failed ? "Can't get the forecast. Check your connection and try again." : 'Checking all ' + hills.length + ' hills…') + '</p>' + (failed ? '<button id="iagain">Try again</button>' : ''); if ($('iagain')) $('iagain').onclick = loadInv; return; }
    invDay = Math.min(invDay, days.length - 1); var d = days[invDay], per = {}, list = d.list.filter(function (p) { per[p.g] = (per[p.g] || 0) + 1; return per[p.g] <= 2; }).slice(0, 12), best = list[0].s;
    var col = { Good: 'g', Possible: 'a', Slim: 'a', Unlikely: 'r' };
    el.innerHTML = '<h1>Best places for a cloud inversion</h1><div class="days">' + days.map(function (q, i) { return '<button data-i="' + i + '" class="' + (i === invDay ? 'on' : '') + '">' + dayName(q.date, i) + '</button>'; }).join('') + '</div>' +
      (best < .15 ? '<p class="warn">Not an inversion day anywhere. ' + 'You need still, settled weather with cloud or fog trapped in the glens.' + (best < .05 ? '' : ' These are the nearest to it.') + '</p>' : '<p>Ranked across every Munro and Corbett, up to two hills from each area.</p>') +
      (best < .05 ? '' : '<ul class="places">' + list.filter(function (p) { return p.s >= .05; }).slice(0, best < .15 ? 4 : 12).map(function (p) {
        var h = byId[p.id], l = Calc.invLabel(p.s);
        return '<li class="row"><span class="tag ' + col[l] + '">' + l + '</span><div><b><a href="' + h.url + '" target="_blank" rel="noopener">' + h.name + '</a></b> ' + h.m + ' m, best around ' + hh(p.t) + '<small>' + h.area + '</small><small>' + (p.top === null ? 'Damp glens, mist may form' : 'Cloud top about ' + p.top + ' m, ' + (h.m - p.top) + ' m below the summit') + '. ' + (p.rise >= .5 ? p.rise + '° warmer air above. ' : '') + 'Summit wind ' + Math.round(p.W) + ' mph.</small><button data-id="' + d.list.indexOf(p) + '">Full forecast</button></div></li>';
      }).join('') + '</ul>') + '<p class="note">' + (best < .05 ? '' : 'Hill names open the route on Walkhighlands. ') + 'Forecasts often miss fog in narrow glens, so check the Low cloud picture on the map that morning. Checked ' + ago(inv.t) + '.</p>';
    el.querySelectorAll('.days button').forEach(function (b) { b.onclick = function () { invDay = +b.dataset.i; drawInv(); }; });
    el.querySelectorAll('.places button').forEach(function (b) { b.onclick = function () { var p = d.list[+b.dataset.id]; openHill(p.id, d.date, p.t); }; });
  }

  // ---------- weekend ----------
  var wk = null, wkDay = -1;
  // Each area is scored on its best three hills, so there is a choice of good hills when you get there.
  function rankWeekend(recs) {
    var by = {};
    cells().forEach(function (group, g) {
      if (recs[g]) group.forEach(function (h) {
        build(recs[g], h.m).forEach(function (d) {
          var o = Calc.dayOut(d.hours.filter(function (x) { return x.light; }), limit);
          if (o) { o.id = h.id; (by[d.date] = by[d.date] || []).push(o); }
        });
      });
    });
    return Calc.weekend(Object.keys(by)).map(function (date) {
      var areas = {}, mine = {};
      by[date].sort(function (a, b) { return b.s - a.s; }).forEach(function (o) { var n = byId[o.id].area; (areas[n] = areas[n] || []).push(o); mine[o.id] = o; });
      return { date: date, mine: mine, areas: Object.keys(areas).map(function (n) { var top = areas[n].slice(0, 3); return { name: n, top: top, s: top.reduce(function (t, o) { return t + o.s; }, 0) / top.length }; }).sort(function (a, b) { return b.s - a.s; }) };
    });
  }
  function loadWk() {
    wk = wk || get('wk', null); drawWk();
    if (wk && wk.limit === limit && Date.now() - wk.t < 3600000 && wk.days.length) return;
    country().then(function (r) {
      wk = { t: r.t, limit: limit, days: rankWeekend(r.recs) }; put('wk', wk); if (tab === 'wk') banner(''); drawWk();
    }).catch(function () { if (tab === 'wk' && wk) banner('No connection. Showing the list saved ' + ago(wk.t) + '.'); drawWk(true); });
  }
  function drawWk(failed) {
    var el = $('wk'), days = wk ? wk.days.filter(function (d) { return d.date >= now().slice(0, 10); }) : [], col = { Good: 'g', Fair: 'a', Poor: 'r' };
    var title = '<h1>Best areas this weekend</h1>';
    if (!days.length) { el.innerHTML = title + '<p>' + (failed ? "Can't get the forecast. Check your connection and try again." : 'Checking all ' + hills.length + ' hills…') + '</p>' + (failed ? '<button id="wagain">Try again</button>' : ''); if ($('wagain')) $('wagain').onclick = loadWk; return; }
    var name = function (d) { return new Date(d.date + 'T12:00').toLocaleDateString('en-GB', { weekday: 'long' }); }, short = function (id) { return byId[id].name.replace(/ \(.*\)$/, ''); };
    var order = days.slice().sort(function (a, b) { return b.areas[0].s - a.areas[0].s; }), at = wkDay < 0 || wkDay >= days.length ? days.indexOf(order[0]) : wkDay, d = days[at], best = d.areas[0];
    var facts = function (o) { return hh(o.from) + ' to ' + hourAfter(o.to) + '. Summit wind up to ' + Math.round(o.W) + ' mph, gusts ' + Math.round(o.gust) + '. ' + (o.rain < .3 ? 'Dry' : (o.rain < 1 ? 'A little ' : '') + (o.snow ? (o.rain < 1 ? 'snow' : 'Snow') : (o.rain < 1 ? 'rain' : 'Rain')) + ' (' + o.rain.toFixed(1) + ' mm)') + '. Clear top ' + o.clear + '%. Feels like ' + deg(o.feels) + '.'; };
    var row = function (o, head, sub) { var l = Calc.outLabel(o.s); return '<li class="row"><span class="tag ' + col[l] + '">' + l + '<small>for a ' + wk.limit + ' mph limit</small></span><div><b>' + head + '</b><small>' + sub + '</small><small>' + facts(o) + '</small><button data-id="' + o.id + '" data-t="' + o.from + '">Full forecast for ' + short(o.id) + '</button></div></li>'; };
    var route = function (id, m) { return '<a href="' + byId[id].url + '" target="_blank" rel="noopener">' + short(id) + '</a>' + (m ? ' (' + byId[id].m + ' m)' : ''); };
    var mine = [hill.id].concat(saved.filter(function (i) { return i !== hill.id; })).filter(function (i) { return d.mine[i]; });
    var lead = d.areas.every(function (q) { return q.top[0].s < .35; }) ? '<p class="warn">Poor on the tops everywhere on ' + name(d) + '. These are the least bad, so a low walk may be the better choice.</p>'
      : '<div class="window ' + (best.s >= .6 ? 'clear' : 'dry') + '"><b>' + best.name + '</b>' + (best.s >= .6 ? 'Best area on ' : 'Best of a mixed day on ') + name(d) + '.' + (order.length > 1 && order[0] !== d && order[0].areas[0].s - best.s > .08 ? ' ' + name(order[0]) + ' looks better.' : '') + '</div>';
    el.innerHTML = title + '<div class="days">' + days.map(function (q, i) { return '<button data-i="' + i + '" class="' + (i === at ? 'on' : '') + '">' + name(q) + ' ' + +q.date.slice(8) + '</button>'; }).join('') + '</div>' + lead +
      '<div class="limit"><label for="wlim">Most summit wind I\'d walk in</label><select id="wlim">' + [15, 20, 25, 30, 35, 40].map(function (v) { return '<option value="' + v + '"' + (v === limit ? ' selected' : '') + '>' + v + ' mph</option>'; }).join('') + '</select></div>' + windWarn() +
      '<h2>Areas, best first</h2><ul class="places">' + d.areas.slice(0, 8).map(function (a) { return row(a.top[0], a.name, 'Try ' + a.top.map(function (o) { return route(o.id, true); }).join(', ')); }).join('') + '</ul>' +
      '<h2>' + (mine.length > 1 ? 'Your hills' : 'Your hill') + ' that day</h2><ul class="places">' + mine.map(function (i) { return row(d.mine[i], route(i), byId[i].area); }).join('') + '</ul>' +
      '<p class="note">Covers every Munro and Corbett. Times and figures are for the best few daylight hours on the first hill named. Hill names open the route on Walkhighlands. Checked ' + ago(wk.t) + (wk.limit === limit ? '' : ', using a ' + wk.limit + ' mph wind limit') + '.</p>';
    el.querySelectorAll('.days button').forEach(function (b) { b.onclick = function () { wkDay = +b.dataset.i; drawWk(failed); }; });
    el.querySelectorAll('.places button').forEach(function (b) { b.onclick = function () { openHill(b.dataset.id, d.date, b.dataset.t); }; });
    $('wlim').onchange = function () { limit = +this.value; put('limit', limit); loadWk(); };
  }

  // ---------- map ----------
  var R = 20037508.34, mx = function (lon) { return lon * R / 180; }, my = function (lat) { return Math.log(Math.tan((90 + lat) * Math.PI / 360)) / Math.PI * R; };
  var LAY = { geo: ['rgb_geocolour', 'White is cloud. At night, low cloud and fog show blue and town lights show gold.'], ir: ['ir105_hrfi', 'Works day and night. The brightest cloud is the highest and coldest.'], fog: ['rgb_fog', 'At night, fog and low cloud show pale green or yellow against pink land, so this one is best for spotting inversions before dawn. Thick high cloud shows dark red. By day, use Satellite instead.'] };
  var view = 'scotland', layer = 'geo', frames = [], fi = 0, timer = null, run = 0, coast = null;
  function box() {
    if (view === 'atlantic') return { b: [-3340000, 6450000, 450000, 9100000], w: 900, z: 4 };
    if (view === 'hill') { var x = mx(hill.lon), y = my(hill.lat), r = 260000; return { b: [x - r, y - r, x + r, y + r], w: 760, z: 7 }; }
    return { b: [-1010000, 7270000, -60000, 8420000], w: 760, z: 5 };
  }
  function wms(layers, b, w, h, extra) { return 'https://view.eumetsat.int/geoserver/wms?service=WMS&version=1.3.0&request=GetMap&crs=EPSG:3857&styles=&layers=' + layers + '&bbox=' + b.map(Math.round).join(',') + '&width=' + w + '&height=' + h + extra; }
  function img(u) { return new Promise(function (res) { var i = new Image(); i.crossOrigin = 'anonymous'; i.onload = function () { res(i); }; i.onerror = function () { res(null); }; i.src = u; }); }
  function text(u) { return fetch(u).then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); }); }
  function startMap() {
    var my_ = ++run, B = box(), b = B.b, W = B.w, H = Math.round(W * (b[3] - b[1]) / (b[2] - b[0])), wantRadar = $('radar').checked, key = 'map:' + view + layer + wantRadar;
    stop(); frames = []; $('stamp').textContent = 'Loading pictures…'; $('cv').width = W; $('cv').height = H; coast = null;
    $('view').querySelectorAll('button').forEach(function (x) { x.className = x.dataset.v === view ? 'on' : ''; }); $('layer').querySelectorAll('button').forEach(function (x) { x.className = x.dataset.v === layer ? 'on' : ''; });
    $('mapnote').textContent = LAY[layer][1] + (wantRadar ? ' Radar colours go from blue (light) to red (heavy). It covers the last two hours and can miss rain behind high ground.' : '');
    img(wms('backgrounds:ne_10m_coastline', b, W, H, '&format=image/png&transparent=true')).then(function (i) {
      if (my_ !== run || !i) return; var c = document.createElement('canvas'); c.width = W; c.height = H; var g = c.getContext('2d'); g.drawImage(i, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = '#ffe08a'; g.fillRect(0, 0, W, H); coast = c; paint();
    });
    var offline = false;
    Promise.all([
      text('https://view.eumetsat.int/geoserver/mtg_fd/' + LAY[layer][0] + '/ows?service=WMS&version=1.3.0&request=GetCapabilities').then(function (t) { return Date.parse(t.match(/<Dimension name="time"[^>]*default="([^"]+)"/)[1]); }),
      wantRadar ? text('https://api.rainviewer.com/public/weather-maps.json').then(function (t) { var j = JSON.parse(t); return j.radar.past.map(function (p) { return { t: p.time * 1000, u: j.host + p.path }; }); }).catch(function () { return []; }) : []
    ]).then(function (r) {
      var list = [], n = wantRadar ? 7 : 13, step = (wantRadar ? 20 : 30) * 60000;
      for (var k = n - 1; k >= 0; k--) { var t = r[0] - k * step, near = r[1].filter(function (p) { return Math.abs(p.t - t) <= 600000; }).sort(function (a, c) { return Math.abs(a.t - t) - Math.abs(c.t - t); })[0]; list.push({ t: t, radar: near ? near.u : null }); }
      put(key, { t: Date.now(), list: list, b: b }); return list;
    }).catch(function () { var o = get(key, null); offline = true; if (o) { b = o.b; return o.list; } return null; }).then(function (list) {
      if (my_ !== run) return;
      if (!list) { $('stamp').textContent = 'No connection, and no pictures saved for this view'; return; }
      var size = 2 * R / Math.pow(2, B.z), tiles = [];
      for (var tx = Math.floor((b[0] + R) / size); tx <= Math.floor((b[2] + R) / size); tx++) for (var ty = Math.floor((R - b[3]) / size); ty <= Math.floor((R - b[1]) / size); ty++) tiles.push([tx, ty]);
      var s = W / (b[2] - b[0]), done = 0, slots = list.map(function (f) { return { t: f.t }; });
      list.slice().reverse().forEach(function (f, back) {
        var slot = slots[list.length - 1 - back];
        Promise.all([img(wms('mtg_fd:' + LAY[layer][0], b, W, H, '&format=image/jpeg&time=' + new Date(f.t).toISOString()))].concat(f.radar ? tiles.map(function (q) { return img(f.radar + '/512/' + B.z + '/' + q[0] + '/' + q[1] + '/2/1_1.png'); }) : [])).then(function (im) {
          if (my_ !== run) return; done++;
          if (im[0]) { slot.sat = im[0]; slot.rad = im.slice(1).map(function (i, k) { return i && { i: i, x: (tiles[k][0] * size - R - b[0]) * s, y: (b[3] - (R - tiles[k][1] * size)) * s, w: size * s }; }).filter(Boolean); slot.noRadar = wantRadar && !slot.rad.length; }
          var last = fi >= frames.length - 1; frames = slots.filter(function (q) { return q.sat; }); $('scrub').max = Math.max(0, frames.length - 1);
          if (last || !timer) fi = frames.length - 1; paint();
          if (done === list.length) {
            if (!frames.length) $('stamp').textContent = offline ? 'No connection, and no pictures saved for this view' : 'The satellite pictures are not available just now';
            else { if (offline) banner('No connection. Showing saved pictures.'); else if (tab === 'map') banner(''); }
          }
        });
      });
    });
  }
  function paint() {
    var f = frames[fi]; if (!f) return; var c = $('cv'), g = c.getContext('2d'), B = box().b, s = c.width / (B[2] - B[0]);
    g.drawImage(f.sat, 0, 0, c.width, c.height); g.globalAlpha = .75; (f.rad || []).forEach(function (r) { g.drawImage(r.i, r.x, r.y, r.w, r.w); }); g.globalAlpha = 1;
    if (coast) g.drawImage(coast, 0, 0);
    var x = (mx(hill.lon) - B[0]) * s, y = (B[3] - my(hill.lat)) * s;
    g.beginPath(); g.arc(x, y, 6, 0, 7); g.fillStyle = '#ff5a3c'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke();
    g.font = '600 16px "Segoe UI",Roboto,sans-serif'; g.lineWidth = 4; g.strokeStyle = '#000b'; var n = hill.name.replace(/ \(.*\)$/, ''); g.strokeText(n, x + 11, y + 5); g.fillStyle = '#fff'; g.fillText(n, x + 11, y + 5);
    $('scrub').value = fi; $('stamp').textContent = new Date(f.t).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }) + (f.noRadar ? ', no radar for this time' : '');
  }
  function stop() { clearInterval(timer); timer = null; $('play').textContent = 'Play'; }
  $('play').onclick = function () {
    if (timer) return stop(); if (frames.length < 2) return; $('play').textContent = 'Pause'; var hold = 0; if (fi >= frames.length - 1) fi = -1;
    timer = setInterval(function () { if (fi >= frames.length - 1 && hold++ < 3) return; hold = 0; fi = (fi + 1) % frames.length; paint(); }, 350);
  };
  $('scrub').oninput = function () { stop(); fi = +this.value; paint(); };
  $('view').onclick = function (e) { if (e.target.dataset.v) { view = e.target.dataset.v; startMap(); } };
  $('layer').onclick = function (e) { if (e.target.dataset.v) { layer = e.target.dataset.v; startMap(); } };
  $('radar').onchange = startMap;

  // ---------- start ----------
  function show(t) {
    tab = t; banner(''); ['hill', 'wk', 'map', 'inv'].forEach(function (x) { $(x).hidden = x !== t; });
    document.querySelectorAll('nav button').forEach(function (b) { b.className = b.dataset.tab === t ? 'on' : ''; });
    if (t === 'map') startMap(); else { run++; stop(); } if (t === 'inv') loadInv(); if (t === 'wk') loadWk();
  }
  document.querySelectorAll('nav button').forEach(function (b) { b.onclick = function () { show(b.dataset.tab); if (b.dataset.tab === 'hill') refresh(); }; });
  function keepSaved() { saved.reduce(function (p, id) { return p.then(function () { return load(byId[id], 3600000).catch(function () {}); }); }, Promise.resolve()); }
  // A refresh comes back to the same screen, day and place on the page. Opening the app afresh starts on Hill.
  window.addEventListener('pagehide', function () {
    try { sessionStorage.setItem('at', JSON.stringify({ tab: tab, day: day, sel: sel, wkDay: wkDay, invDay: invDay, view: view, layer: layer, radar: $('radar').checked, y: window.scrollY })); } catch (e) {}
  });
  var at = null; try { at = JSON.parse(sessionStorage.getItem('at')); } catch (e) {}
  if (at) { day = at.day; sel = at.sel; wkDay = at.wkDay; invDay = at.invDay; view = at.view; layer = at.layer; $('radar').checked = at.radar; }
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  drawWalks(); show(at ? at.tab : 'hill'); if (tab === 'hill') refresh(); if (at) scrollTo(0, at.y);
  keepSaved();
  window.addEventListener('online', function () { if (tab === 'hill') refresh(); else show(tab); keepSaved(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && tab === 'hill') { refresh(); keepSaved(); } });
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
