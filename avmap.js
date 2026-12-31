// The zoomable avalanche map. Leaflet (the map engine) and the map pictures are fetched when the Avalanche screen first
// opens; with no signal the plain outline map in app.js stays. Ground is shaded with the SAIS forecast: the height data
// gives each spot's height and the way it faces, and Aval.at looks up the hazard for that.
var AvMap = (function () {
  var CDN = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet', GROUND = 10, RGB = { 1: [204, 255, 102], 2: [255, 255, 0], 3: [255, 153, 0], 4: [230, 0, 0], 5: [92, 0, 8] };
  var LABEL = { 2: 'r', 3: 'l', 4: 'l', 5: 'r', 6: 'l', 7: 'r' };
  var map = null, box = null, home = null, recs = {}, shade = null, outlines = null, names = null, pins = null, loading = null, cfg = null, noGround = false;
  function engine() {
    if (!loading) loading = Promise.all([['link', '.css', 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY='], ['script', '.js', 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=']].map(function (q) {
      return new Promise(function (yes, no) {
        var e = document.createElement(q[0]); e.integrity = q[2]; e.crossOrigin = 'anonymous'; e.onload = yes; e.onerror = function () { e.remove(); no(); };
        if (q[0] === 'link') { e.rel = 'stylesheet'; e.href = CDN + q[1]; } else e.src = CDN + q[1];
        document.head.appendChild(e);
      });
    })).catch(function (e) { loading = null; throw e || new Error('map'); });
    return loading;
  }
  function tile(co, done) {
    var c = document.createElement('canvas'), S = 256, img = new Image(); c.width = c.height = S;
    var span = Math.pow(2, co.z), lonAt = function (x) { return (co.x + x / S) / span * 360 - 180; }, X = function (lon) { return ((lon + 180) / 360 * span - co.x) * S; };
    var Y = function (lat) { var r = lat * Math.PI / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * span - co.y) * S; };
    var hits = Aval.AREAS.filter(function (a) {
      return recs[a.n] && a.rings.some(function (r) { var xs = r.map(function (p) { return X(p[0]); }), ys = r.map(function (p) { return Y(p[1]); }); return Math.max.apply(null, xs) > 0 && Math.min.apply(null, xs) < S && Math.max.apply(null, ys) > 0 && Math.min.apply(null, ys) < S; });
    });
    if (!hits.length) { setTimeout(function () { done(null, c); }, 0); return c; }
    img.crossOrigin = 'anonymous';
    var tries = 0, url = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/' + co.z + '/' + co.x + '/' + co.y + '.png';
    img.onerror = function () { if (++tries < 3) setTimeout(function () { img.src = url; }, 700 * tries); else done(new Error('height data'), c); };
    img.onload = function () {
      var t = document.createElement('canvas'), g = t.getContext('2d', { willReadFrequently: true }), out = c.getContext('2d'); t.width = t.height = S; g.drawImage(img, 0, 0);
      var d = g.getImageData(0, 0, S, S).data, H = new Float32Array(S * S), K = co.z >= 13 ? 3 : co.z === 12 ? 2 : 1;
      for (var i = 0; i < S * S; i++) H[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
      hits.forEach(function (a) {
        var pic = g.createImageData(S, S), q = pic.data, rec = recs[a.n];
        for (var y = 0; y < S; y++) for (var x = 0; x < S; x++) {
          var n = y * S + x, x0 = Math.max(0, x - K), x1 = Math.min(S - 1, x + K), y0 = Math.max(0, y - K), y1 = Math.min(S - 1, y + K);
          var east = (H[y * S + x1] - H[y * S + x0]) / (x1 - x0), north = (H[y0 * S + x] - H[y1 * S + x]) / (y1 - y0);
          var way = (Math.round(Math.atan2(-east, -north) / (Math.PI / 4)) + 8) % 8, col = RGB[Aval.at(rec, H[n], way)];
          if (col) { q[n * 4] = col[0]; q[n * 4 + 1] = col[1]; q[n * 4 + 2] = col[2]; q[n * 4 + 3] = 255; }
        }
        g.putImageData(pic, 0, 0); out.save(); out.beginPath();
        a.rings.forEach(function (r) { r.forEach(function (p, i) { out[i ? 'lineTo' : 'moveTo'](X(p[0]), Y(p[1])); }); out.closePath(); });
        out.clip(); out.drawImage(t, 0, 0); out.restore();
      });
      done(null, c);
    };
    img.src = url;
    return c;
  }
  function make() {
    box = document.createElement('div'); box.className = 'avbig'; box.setAttribute('role', 'region'); box.setAttribute('aria-label', 'Avalanche map. Zoom in to see each slope');
    cfg.slot.replaceWith(box);
    map = L.map(box, { zoomSnap: .25, zoomDelta: 1, wheelPxPerZoomLevel: 100, maxZoom: 16, dragging: false, zoomControl: false, attributionControl: false, maxBounds: [[55.2, -8], [59.2, -1]], maxBoundsViscosity: .8 });
    L.control.attribution({ prefix: false }).addTo(map); L.control.zoom({ position: 'topright' }).addTo(map);
    home = L.latLngBounds([]); Aval.AREAS.forEach(function (a) { a.rings.forEach(function (r) { r.forEach(function (p) { home.extend([p[1], p[0]]); }); }); });
    L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { subdomains: 'abc', minZoom: 9, maxNativeZoom: 16, maxZoom: 16, className: 'topo', attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors, SRTM, &copy; <a href="https://opentopomap.org" target="_blank" rel="noopener">OpenTopoMap</a> (<a href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noopener">CC-BY-SA</a>). <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">Height data</a>' }).addTo(map);
    // Zoomed out, plain land like the Best areas map. The detailed map takes over from zoom 9.
    var land = COAST.d.split('M').slice(1).map(function (r) { var n = r.match(/-?[\d.]+/g).map(Number), out = []; for (var i = 0; i + 1 < n.length; i += 2) out.push([COAST.north - n[i + 1] / COAST.ky, COAST.west + n[i] / COAST.kx]); return out; });
    map.createPane('land'); map.getPane('land').style.zIndex = 150;
    L.polygon(land.map(function (r) { return [r]; }), { pane: 'land', color: '#6d7a80', weight: 1, fillColor: '#eceee6', fillOpacity: 1, interactive: false }).addTo(map);
    map.createPane('shade'); map.getPane('shade').style.zIndex = 350;
    var Shade = L.GridLayer.extend({ createTile: tile });
    shade = new Shade({ pane: 'shade', minZoom: GROUND, maxNativeZoom: 13, maxZoom: 16 }).addTo(map);
    // If the height data doesn't arrive, colour the whole area instead, so it never looks clear when it isn't.
    shade.on('tileerror', function () { if (!noGround) { noGround = true; settle(); } });
    outlines = L.layerGroup().addTo(map); names = L.layerGroup().addTo(map); pins = L.layerGroup();
    var all = L.Control.extend({ options: { position: 'topleft' }, onAdd: function () { var b = L.DomUtil.create('button', 'avall'); b.textContent = 'Whole map'; L.DomEvent.disableClickPropagation(b); b.onclick = function () { fit(true); }; return b; } });
    new all().addTo(map);
    map.on('zoomend', settle); box.addEventListener('touchstart', cfg.held, { passive: true });
  }
  function atHome() { return map.getZoom() <= map.getMinZoom() + .01; }
  function fit(move) { map.setMinZoom(0); var z = map.getBoundsZoom(home, false, L.point(150, 24)); if (move) map.setView(home.getCenter(), z, { animate: false }); map.setMinZoom(z); settle(); }
  // Whole map: one finger scrolls the page. Zoomed in: one finger moves the map.
  function settle() {
    var near = map.getZoom() >= GROUND, h = atHome();
    map.dragging[h ? 'disable' : 'enable'](); box.classList.toggle('home', h); box.classList.toggle('near', near); box.classList.toggle('named', map.getZoom() >= 12);
    outlines.eachLayer(function (l) { l.setStyle({ fillOpacity: !near ? .85 : noGround ? .4 : 0 }); });
    if (near) { names.remove(); pins.addTo(map); } else { pins.remove(); names.addTo(map); }
  }
  function fill() {
    outlines.clearLayers(); names.clearLayers(); pins.clearLayers();
    Aval.AREAS.forEach(function (a) {
      var rec = recs[a.n], l = rec ? rec.l : 0, shape = L.polygon(a.rings.map(function (r) { return r.map(function (p) { return [p[1], p[0]]; }); }), { color: '#23281f', weight: 1.5, fillColor: RGB[l] ? 'rgb(' + RGB[l].join() + ')' : '#fff', interactive: false }), b = shape.getBounds(), side = LABEL[a.n];
      outlines.addLayer(shape);
      names.addLayer(L.marker(a.n === 2 ? [57.25, -3.62] : [b.getCenter().lat, side === 'r' ? b.getEast() : b.getWest()], { interactive: false, keyboard: false, icon: L.divIcon({ className: 'avname ' + side, iconSize: [0, 0], html: '<div><b>' + a.name.replace('Northern', 'N').replace('Southern', 'S') + '</b>' + (rec ? Aval.LEVELS[l] : 'No forecast') + '</div>' }) }));
    });
    // The same pins as the Best areas map. Tapping one opens its Walkhighlands page.
    cfg.hills.forEach(function (h) {
      var name = h.name.replace(/ \(.*\)$/, '').replace(/&/g, '&amp;').replace(/</g, '&lt;'), mine = cfg.own.indexOf(h.id) >= 0;
      var p = L.marker([h.lat, h.lon], { title: name + ', ' + h.m + ' m', alt: name, riseOnHover: true, zIndexOffset: mine ? 1000 : 0, icon: L.divIcon({ className: 'avpin' + (mine ? ' mine' : ''), iconSize: [32, 32], iconAnchor: [16, 28], html: '<svg viewBox="-16 -28 32 32" width="32" height="32" aria-hidden="true"><path d="M0 0c-1.500-5-6-8-6-13.500a6 6 0 0 1 12 0c0 5.500-4.500 8.500-6 13.500Z"/><circle cy="-13.500" r="2"/></svg><span>' + name + '</span>' }) });
      p.on('click', function () { window.open(h.url, '_blank', 'noopener'); }); pins.addLayer(p);
    });
  }
  // o: slot (the outline map to replace), recs (by area number), hills, own (ids), held
  function show(o) {
    cfg = o; recs = o.recs;
    return engine().then(function () {
      if (cfg !== o || !o.slot.isConnected) return;
      var first = !map; if (first) make(); else o.slot.replaceWith(box);
      // Taken off and put back, because Leaflet's redraw() asks for tiles that don't exist at in-between zooms.
      shade.remove(); map.invalidateSize({ animate: false }); fill(); noGround = false; fit(first || atHome()); shade.addTo(map);
    });
  }
  return { show: show, resize: function () { if (map && box.isConnected) { var h = atHome(); map.invalidateSize({ animate: false }); fit(h); } }, map: function () { return map; } };
})();
