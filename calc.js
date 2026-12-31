// All the weather sums. No screen code in here, so it can be tested on its own.
var Calc = (function () {
  var LEVELS = [1000, 975, 950, 925, 900, 850, 800];
  var clamp = function (x, a, b) { return Math.max(a, Math.min(b, x)); };
  var ok = function (x) { return x !== null && x !== undefined && !isNaN(x); };

  // The air above the hill at hour i: height, temperature, humidity, wind.
  function profile(h, i) {
    return LEVELS.map(function (p) {
      var g = function (n) { var a = h[n + '_' + p + 'hPa']; return a ? a[i] : null; };
      return { z: g('geopotential_height'), T: g('temperature'), RH: g('relative_humidity'), W: g('wind_speed'), D: g('wind_direction') };
    }).filter(function (l) { return ok(l.z) && ok(l.T) && ok(l.RH) && ok(l.W); })
      .sort(function (a, b) { return a.z - b.z; });
  }
  function at(prof, z, key) {
    if (!prof.length) return null;
    if (z <= prof[0].z) return prof[0][key];
    for (var k = 1; k < prof.length; k++) if (z <= prof[k].z) {
      var a = prof[k - 1], b = prof[k], f = (z - a.z) / (b.z - a.z);
      if (key === 'D') return f < 0.5 ? a.D : b.D;
      return a[key] + f * (b[key] - a[key]);
    }
    return prof[prof.length - 1][key];
  }
  // Below the model's own ground every level just repeats the sheltered ground wind, which would
  // make a summit look far calmer than it is. There, use the first level in open air instead.
  function summitWind(prof, top) {
    var open = prof.filter(function (l) { return Math.abs(l.W - prof[0].W) > 0.3; })[0];
    return open && top < open.z && prof[1] && Math.abs(prof[1].W - prof[0].W) <= 0.3 ? Math.max(open.W, prof[0].W) : at(prof, top, 'W');
  }
  function feels(T, mph) {
    var v = mph * 1.609;
    if (T > 10 || v < 4.8) return T;
    var p = Math.pow(v, 0.16);
    return Math.min(T, 13.12 + 0.6215 * T - 11.37 * p + 0.3965 * T * p);
  }
  // Heights where the air is damp enough to be cloud: [[base, top], ...]
  function cloudBands(prof, low) {
    var out = [], cur = null;
    if (!prof.length || (ok(low) && low < 10)) return out;
    for (var z = 0; z <= 1800; z += 25) {
      if (at(prof, z, 'RH') >= 95) { if (!cur) { cur = [z, z]; out.push(cur); } cur[1] = z; }
      else cur = null;
    }
    return out.filter(function (b) { return b[1] - b[0] >= 50; });
  }
  function freezing(prof) {
    if (!prof.length) return null;
    if (prof[0].T <= 0) return 0;
    for (var k = 1; k < prof.length; k++) if (prof[k].T <= 0) {
      var a = prof[k - 1], b = prof[k];
      return Math.round(a.z + (b.z - a.z) * a.T / (a.T - b.T));
    }
    return null; // above everything we can see
  }
  function clearChance(rh, low, rain) {
    var c = (98 - rh) / 16;
    if (ok(low)) c = Math.max(c, (1 - low / 100) * 0.9);
    if (rain > 0.2) c *= 0.7;
    return Math.round(clamp(c, 0.05, 0.95) * 20) * 5;
  }
  // 0 to 1. Needs cloud filling the glens, a dry summit above it, warmer air on top and light wind.
  function inversion(prof, top, low, vis, rain, clear) {
    if (!prof.length) return { score: 0, top: null, rise: 0 };
    var bands = cloudBands(prof, low), lid = null, inCloud = false;
    bands.forEach(function (b) {
      if (b[0] <= top + 25 && b[1] >= top - 60) inCloud = true;
      else if (b[1] < top - 60) lid = b[1];
    });
    var fog = ok(vis) && vis < 1000;
    if (lid === null && fog && !inCloud) lid = 250;
    var cover = lid === null ? 0 : Math.max(ok(low) ? low / 100 : 0.5, fog ? 0.8 : 0);
    var rise = 0, coldest = Infinity;
    for (var z = 0; z <= top + 150; z += 25) {
      var T = at(prof, z, 'T'); if (T < coldest) coldest = T;
      rise = Math.max(rise, T - coldest);
    }
    if (lid === null && !inCloud && rise > 1) { // damp glens under warm air: mist may form
      var damp = Math.max(at(prof, 100, 'RH'), at(prof, 300, 'RH'));
      if (damp >= 85) cover = 0.35;
    }
    var W = summitWind(prof, top);
    var s = cover * clear / 100 * (0.35 + 0.65 * Math.min(1, rise / 3)) * clamp(1 - (W - 15) / 22, 0.3, 1);
    if (rain > 0.1) s *= 0.4;
    return { score: inCloud ? 0 : s, top: lid, rise: Math.round(rise * 10) / 10 };
  }
  function invLabel(s) { return s >= 0.6 ? 'Good' : s >= 0.35 ? 'Possible' : s >= 0.15 ? 'Slim' : 'Unlikely'; }

  function hour(h, i, top) {
    var p = profile(h, i), mid = Math.round(top / 2), v = function (n) { return h[n] ? h[n][i] : null; };
    if (!p.length) return null;
    var W = summitWind(p, top), T = at(p, top, 'T'), low = v('cloud_cover_low'), rain = v('precipitation') || 0;
    var clear = clearChance(at(p, top, 'RH'), low, rain);
    var spot = function (z) { var t = at(p, z, 'T'), w = at(p, z, 'W'); return { z: z, T: t, W: w, feels: feels(t, w) }; };
    var start = spot(Math.min(150, mid));
    // Glens are sheltered: use the ground-level wind at the start, not the open-air wind.
    if (ok(v('wind_speed_10m'))) { start.W = Math.min(start.W, v('wind_speed_10m')); start.feels = feels(start.T, start.W); }
    var half = spot(mid); half.W = (start.W + W) / 2; half.feels = feels(half.T, half.W);
    return {
      time: h.time[i], T: T, W: W, D: at(p, top, 'D'), gust: Math.max(v('wind_gusts_10m') || 0, W * 1.25),
      feels: feels(T, W), rain: rain, prob: v('precipitation_probability'), snow: T < 1, clear: clear,
      bands: cloudBands(p, low), freeze: freezing(p), mid: half, start: start,
      inv: inversion(p, top, low, v('visibility'), rain, clear)
    };
  }

  function bestWindow(hours, limit) {
    var runs = function (test) {
      var best = [], cur = [];
      hours.forEach(function (x) { if (test(x)) { cur.push(x); if (cur.length > best.length) best = cur; } else cur = []; });
      return best;
    };
    var good = function (x) { return x.rain <= 0.1 && x.W <= limit && x.gust <= limit * 1.5; };
    var a = runs(function (x) { return good(x) && x.clear >= 50; });
    if (a.length >= 3) return { kind: 'clear', hours: a };
    var b = runs(good);
    if (b.length >= 2) return { kind: 'dry', hours: b };
    if (!hours.length) return null;
    var n = Math.min(3, hours.length), best = null, low = Infinity;
    for (var i = 0; i + n <= hours.length; i++) {
      var s = hours.slice(i, i + n), c = s.reduce(function (t, x) { return t + x.rain * 8 + x.W + (100 - x.clear) / 10; }, 0);
      if (c < low) { low = c; best = s; }
    }
    return { kind: 'none', hours: best };
  }

  // The most wind that can still rate as Iffy: a bit over his limit, but never more than 40 mph unless he chose that himself.
  function iffyMax(limit) { return Math.max(limit, Math.min(limit * 1.3, 40)); }
  // How much the wind takes off a rating. Within his limit it costs little, because that is wind he is happy with.
  // Past the limit it slides down through Iffy to Poor to Bad, and never quite to nothing, so the least bad still sorts to the top.
  var SLIDE = [[1, 0.8], [1.08, 0.345], [1.3, 0.168], [1.6, 0.052], [2, 0.02], [3, 0.003]];
  function ease(W, gust, limit) {
    var r = Math.max(W / limit, gust / (limit * 1.5)), k = 1;
    if (r <= 1) return 1 - 0.2 * Math.pow(r, 8);
    if (W > iffyMax(limit)) r = Math.max(r, 1.3);
    while (k < SLIDE.length - 1 && r > SLIDE[k][0]) k++;
    var a = SLIDE[k - 1], b = SLIDE[k];
    return a[1] * Math.pow(b[1] / a[1], (r - a[0]) / (b[0] - a[0]));
  }
  // How good a hill day is, 0 to 1: the best five daylight hours in a row, judged on wind, rain and view.
  // The worst hour counts as well as the average, so one stormy hour can't hide.
  function dayOut(hours, limit) {
    if (hours.length < 3) return null;
    var pts = hours.map(function (x) {
      // Smooth curves that never quite reach zero, so on a bad day the least bad still sorts to the top.
      var wind = ease(x.W, x.gust, limit), dry = 1 / (1 + Math.pow(x.rain / 0.6, 1.5));
      return wind * dry * (0.45 + 0.55 * x.clear / 100);
    });
    var n = Math.min(5, hours.length), best = null;
    for (var i = 0; i + n <= hours.length; i++) {
      var p = pts.slice(i, i + n), s = (p.reduce(function (a, b) { return a + b; }, 0) / n + Math.min.apply(null, p)) / 2;
      // The windiest hour caps the lot, so a day that goes over the limit is never better than Iffy.
      hours.slice(i, i + n).forEach(function (x) { if (x.W > limit * 1.08) s = Math.min(s, ease(x.W, x.gust, limit)); });
      if (!best || s > best.s) best = { s: s, hours: hours.slice(i, i + n) };
    }
    var h = best.hours, max = function (k) { return Math.max.apply(null, h.map(function (x) { return x[k]; })); }, sum = function (k) { return h.reduce(function (a, x) { return a + x[k]; }, 0); };
    return { s: best.s, from: h[0].time, to: h[n - 1].time, W: max('W'), gust: max('gust'), rain: sum('rain'), clear: Math.round(sum('clear') / n / 5) * 5,
      feels: Math.min.apply(null, h.map(function (x) { return x.feels; })), snow: h.some(function (x) { return x.rain > 0.1 && x.snow; }) };
  }
  var BANDS = [[0.8, 'Very good'], [0.6, 'Good'], [0.35, 'Fair'], [0.17, 'Iffy'], [0.05, 'Poor'], [-1, 'Bad']];
  function outLabel(s) { return BANDS.filter(function (b) { return s >= b[0]; })[0][1]; }

  // How good the sunrise should look from the top, 0 to 1, from the hours either side of it.
  // part is how far sunrise falls between hour i and the next, 0 to 1. Wind is left to windy().
  // Needs the top out of the cloud, no thick cloud above it, and is best with some thin high cloud to catch the colour.
  function sunrise(h, i, top, part) {
    part = part || 0;
    var one = function (k) {
      var x = hour(h, k, top); if (!x) return null;
      var c = function (n) { var a = h['cloud_cover_' + n], v = a ? a[k] : null; return ok(v) ? v : 0; }, low = c('low'), mid = c('mid'), high = c('high');
      var under = x.inv.top !== null && x.inv.score > 0, lid = under ? low * 0.15 : low, thin = Math.max(high, mid <= 50 ? mid : 0);
      var s = x.clear / 100 * (1 - 0.8 * lid / 100) * (1 - 0.75 * Math.max(0, mid - 30) / 70) * (thin >= 15 && thin <= 75 ? 1 : thin < 15 ? 0.85 : 0.65) / (1 + Math.pow(x.rain / 0.6, 1.5));
      return { s: Math.min(1, s + (under ? 0.25 * x.inv.score : 0)), x: x, sky: x.clear < 40 ? 'Top likely in cloud' : under && x.inv.score >= 0.35 ? 'Cloud below you' : lid >= 75 || mid >= 80 ? 'Cloud likely to hide the sun' : thin >= 15 && thin <= 75 ? 'High cloud to catch the colour' : thin > 75 ? 'Hazy high cloud' : lid >= 35 || mid >= 35 ? 'Broken cloud' : 'Clear sky' };
    };
    var a = one(i), b = i + 1 < h.time.length ? one(i + 1) : a; if (!a) return null; b = b || a;
    var m = function (k) { return Math.max(a.x[k], b.x[k]); };
    return { q: a.s * (1 - part) + b.s * part, sky: (part < 0.5 ? a : b).sky, W: m('W'), gust: m('gust'), rain: m('rain'), snow: a.x.snow, clear: Math.round((a.x.clear * (1 - part) + b.x.clear * part) / 5) * 5, feels: Math.min(a.x.feels, b.x.feels), inv: Math.max(a.x.inv.score, b.x.inv.score) };
  }
  // Wind counts against it the same way as for a day out: over the limit is never better than Iffy.
  function windy(q, W, gust, limit) { return q * ease(W, gust, limit); }

  // Was the forecast right? f is what was forecast, w is what was found on the hill.
  var WINDS = [['Calm, under 10 mph', 0, 10], ['Breezy, 10 to 20 mph', 10, 20], ['Windy, 20 to 30 mph', 20, 30], ['Very windy, 30 to 40 mph', 30, 40], ['Hard to stand, over 40 mph', 40, 999]];
  function check(f, w) {
    var b = WINDS[w.wind], wet = f.rain > 0.1;
    return { wind: f.W >= b[1] - 5 && f.W <= b[2] + 5, cloud: w.cloud === 'clear' ? f.clear >= 50 : w.cloud === 'in' ? f.clear < 50 : f.clear >= 25 && f.clear <= 75, rain: (w.rain !== 'dry') === wet };
  }

  function layers(hours) {
    if (!hours.length) return null;
    var min = function (f) { return Math.min.apply(null, hours.map(f)); }, max = function (f) { return Math.max.apply(null, hours.map(f)); };
    var cold = min(function (x) { return x.feels; }), start = hours[0].start.feels, warm = max(function (x) { return x.start.T; });
    var wind = max(function (x) { return x.W; }), wet = hours.some(function (x) { return x.rain > 0.1; });
    var snow = hours.some(function (x) { return x.rain > 0.1 && x.snow; }), icy = min(function (x) { return x.T; }) <= 0;
    var off = [], top = [], bag = [];
    if (start > 15) off.push('Light wicking T-shirt', 'Light walking trousers or shorts');
    else if (start > 7) off.push('Wicking base layer', 'Thin fleece, ready to come off on the climb', 'Walking trousers');
    else if (start > 0) off.push('Long-sleeved base layer', 'Fleece', 'Walking trousers', 'Thin gloves');
    else off.push('Warm long-sleeved base layer', 'Fleece', 'Thermal leggings under winter trousers', 'Hat and gloves');
    if (wet) off.push('Waterproof jacket and trousers on or to hand');

    if (cold > 12) top.push(wind > 15 ? 'Windproof over your T-shirt' : 'Nothing extra needed on the move');
    else if (cold > 3) top.push('Fleece', 'Windproof or waterproof shell', 'Thin hat and gloves');
    else if (cold > -7) top.push('Fleece', 'Waterproof shell to block the wind', 'Insulated jacket when you stop', 'Warm hat and gloves');
    else top.push('Fleece plus an insulated jacket that fits under your shell', 'Waterproof shell, hood up', 'Thick gloves or mitts with a thin pair under', 'Warm hat and neck tube over the face');
    if (cold <= -7 && wind > 30 || snow && wind > 25) top.push('Goggles');

    if (!wet) bag.push('Waterproof jacket and trousers');
    bag.push(cold > 3 ? 'Spare warm layer' : 'Spare insulated layer', 'Spare gloves');
    if (cold <= 3) bag.push('Head torch and shelter bag');
    if (warm > 15) bag.push('Sun hat, sun cream and extra water');
    return { start: Math.round(start), cold: Math.round(cold), off: off, top: top, bag: bag, icy: icy };
  }

  return { LEVELS: LEVELS, profile: profile, at: at, feels: feels, cloudBands: cloudBands, freezing: freezing, clearChance: clearChance,
    inversion: inversion, invLabel: invLabel, hour: hour, bestWindow: bestWindow, WINDS: WINDS, check: check, dayOut: dayOut, sunrise: sunrise, windy: windy, outLabel: outLabel, BANDS: BANDS, iffyMax: iffyMax, layers: layers };
})();
if (typeof module !== 'undefined') module.exports = Calc;
