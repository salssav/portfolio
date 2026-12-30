/*
 * plastic.js — the film the photo is wrapped in.
 *
 * Two layers between the photo and the fog, so they only show where the fog
 * has been wiped away:
 *   creases  soft folds in the plastic: a light edge and a shadow edge each,
 *            blurred a little so they read as relief, not as drawn lines
 *   sheen    a glossy band of light that drifts with the cursor, like tilting
 *            a photo in a plastic sleeve under a lamp
 *
 *   Plastic.mount(heroElement, { creases: 0.55, sheen: 0.5 })
 */
(function () {
  'use strict';

  var DEFAULTS = {
    creases: 0.55,     // strength of the folds (0 = none, 1 = strong)
    count: 22,         // how many creases
    softness: 2,       // blur on the creases, css px (higher = softer, more out of focus)
    sheen: 0.5,        // strength of the glossy highlight (0–1)
    follow: 28,        // how far the sheen drifts with the cursor, css px
    seed: 5            // change it for a different pattern of folds
  };

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function makeCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
  }

  // blur `src` onto `g`; Safari has no canvas filters, so there it uses fog.js's soft copy instead
  function drawSoft(g, src, radius) {
    if (window.Fog && !Fog.supportsFilter) {
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      g.drawImage(Fog.softCopy(src, src.width, src.height, radius), 0, 0, src.width, src.height);
      return;
    }
    g.filter = 'blur(' + radius + 'px)';
    g.drawImage(src, 0, 0);
    g.filter = 'none';
  }

  // Draws on neutral grey: with mix-blend-mode "hard-light", grey changes nothing,
  // lighter grey lifts the photo and darker grey shades it.
  function drawCreases(canvas, s, o) {
    var w = canvas.width, h = canvas.height;
    var g = canvas.getContext('2d');
    g.fillStyle = 'rgb(128,128,128)';
    g.fillRect(0, 0, w, h);
    if (o.creases <= 0) return;

    var tmp = makeCanvas(w, h), t = tmp.getContext('2d');
    var rnd = mulberry32(o.seed);
    var diag = Math.hypot(w, h);
    t.lineCap = 'round';
    t.lineJoin = 'round';

    function line(pts, dx, dy, style, width, ctx) {
      t = ctx || t;
      t.beginPath();
      t.moveTo(pts[0][0] + dx, pts[0][1] + dy);
      for (var i = 1; i < pts.length; i++) t.lineTo(pts[i][0] + dx, pts[i][1] + dy);
      t.strokeStyle = style;
      t.lineWidth = width;
      t.stroke();
    }

    // 1. broad, gentle bulges in the film: on their own layer, blurred a lot so they swell softly
    var swell = makeCanvas(w, h), sw = swell.getContext('2d'), creaseCtx = t;
    sw.lineCap = 'round';
    for (var i = 0; i < 6; i++) {
      var bx = rnd() * w, by = rnd() * h, ba = rnd() * Math.PI;
      var bl = diag * (0.5 + rnd() * 0.5);
      var bpts = [[bx - Math.cos(ba) * bl / 2, by - Math.sin(ba) * bl / 2], [bx + Math.cos(ba) * bl / 2, by + Math.sin(ba) * bl / 2]];
      var light = rnd() > 0.5;
      line(bpts, 0, 0, light ? 'rgba(255,255,255,' + (0.14 * o.creases) + ')' : 'rgba(0,0,0,' + (0.09 * o.creases) + ')', (50 + rnd() * 120) * s, sw);
    }
    t = creaseCtx;
    drawSoft(g, swell, 40 * s);

    // 2. creases: long, mostly straight, with a kink or two.
    // `count` is for a laptop-sized screen; a phone gets fewer, so they aren't crowded
    var area = (w / s) * (h / s), count = Math.round(o.count * Math.min(1, Math.sqrt(area / (1280 * 720))));
    for (i = 0; i < count; i++) {
      var x = rnd() * w, y = rnd() * h, a = rnd() * Math.PI * 2;
      var len = diag * (0.15 + Math.pow(rnd(), 1.5) * 0.6);
      var segs = 1 + (rnd() * 3 | 0), step = len / segs;
      var pts = [[x, y]];
      for (var k = 0; k < segs; k++) {
        a += (rnd() - 0.5) * 0.7;
        x += Math.cos(a) * step; y += Math.sin(a) * step;
        pts.push([x, y]);
      }
      // the crease's normal, from its overall direction
      var ex = pts[pts.length - 1][0] - pts[0][0], ey = pts[pts.length - 1][1] - pts[0][1];
      var el = Math.hypot(ex, ey) || 1, nx = -ey / el, ny = ex / el;
      var off = (1 + rnd() * 2.5) * s;
      var k2 = (0.35 + rnd() * 0.65) * o.creases;
      line(pts, -nx * off, -ny * off, 'rgba(255,255,255,' + (0.55 * k2) + ')', (1 + rnd() * 2) * s);
      line(pts, nx * off, ny * off, 'rgba(0,0,0,' + (0.32 * k2) + ')', (1.5 + rnd() * 3) * s);
    }

    drawSoft(g, tmp, o.softness * s);
  }

  function mount(el, options) {
    var o = {};
    for (var k in DEFAULTS) o[k] = DEFAULTS[k];
    for (k in options) o[k] = options[k];

    var before = el.querySelector('[data-fog]');
    var film = el.querySelector('.hero__film');
    if (!film) { film = document.createElement('canvas'); film.className = 'hero__film'; film.setAttribute('aria-hidden', 'true'); el.insertBefore(film, before); }
    var sheen = el.querySelector('.hero__sheen');
    if (!sheen) { sheen = document.createElement('div'); sheen.className = 'hero__sheen'; sheen.setAttribute('aria-hidden', 'true'); el.insertBefore(sheen, before); }
    sheen.style.opacity = o.sheen;

    function build() {
      var r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      // the creases are soft, so they don't need full resolution
      var s = Math.min(window.devicePixelRatio || 1, 1.5) * 0.75;
      film.width = Math.round(r.width * s);
      film.height = Math.round(r.height * s);
      drawCreases(film, s, o);
    }
    build();

    var timer = 0, lastSize = '';
    if ('ResizeObserver' in window) new ResizeObserver(function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        var r = el.getBoundingClientRect(), size = Math.round(r.width) + 'x' + Math.round(r.height);
        if (size !== lastSize) { lastSize = size; build(); }
      }, 150);
    }).observe(el);

    // the sheen drifts the opposite way to the cursor, as if the light stays put and the film tilts
    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduced && o.follow > 0) {
      var pending = false, px = 0, py = 0;
      el.addEventListener('pointermove', function (e) {
        if (e.pointerType && e.pointerType !== 'mouse') return; // a finger is wiping: the film stays put
        var r = el.getBoundingClientRect();
        px = ((e.clientX - r.left) / r.width - 0.5) * 2;
        py = ((e.clientY - r.top) / r.height - 0.5) * 2;
        if (pending) return;
        pending = true;
        requestAnimationFrame(function () {
          pending = false;
          sheen.style.transform = 'translate3d(' + (-px * o.follow).toFixed(1) + 'px,' + (-py * o.follow * 0.6).toFixed(1) + 'px,0)';
        });
      }, { passive: true });
    }
  }

  window.Plastic = { mount: mount, defaults: DEFAULTS };
})();
