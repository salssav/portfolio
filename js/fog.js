/*
 * fog.js — "behind the plastic"
 *
 * A foggy, translucent film over a photo. The visitor wipes it away with the
 * cursor (or a finger), and it slowly comes back when they stop.
 *
 *   Fog.mount(element, { src: 'photo.jpg', texture: 'plastic-scan.jpg' })
 *
 * The element needs a <canvas> child (or one is created). The sharp photo is
 * NOT drawn here: put it in the page as a normal <img> under the canvas, so it
 * has alt text, loads early and still shows if JavaScript fails.
 *
 * How it works — one visible canvas, three offscreen ones:
 *   fog     blurred photo + milky film + plastic texture  (painted once)
 *   tex     the plastic texture alone                      (painted once)
 *   mask    where the fog has been wiped                   (low-res, soft)
 *   frame = fog − mask, then a faint pass of tex on top so the plastic is
 *           still there even where it's been wiped clean.
 */
(function () {
  'use strict';

  var DEFAULTS = {
    src: null,               // photo under the fog (required)
    texture: null,           // url of a scanned plastic/resin texture; null = procedural placeholder
    textureBlend: 'screen',  // how a scanned texture sits on the fog (scans on black → 'screen')
    blur: 22,                // fog blur, css px
    milk: [236, 233, 228],   // colour of the film
    milkOpacity: 0.44,
    film: 0.3,               // how much plastic texture stays visible after wiping (0–1)
    brush: 95,               // brush radius, css px (scaled down on small screens)
    returnDelay: 900,        // ms of stillness before the fog starts coming back
    returnTime: 4200,        // ms for it to fully come back
    hover: true,             // mouse wipes on hover; touch/pen always wipe on drag
    seed: 11,                // procedural texture seed
    reducedMotion: null,     // null = follow the OS setting
    onReady: null,
    onFirstWipe: null
  };

  var MASK_SCALE = 0.5;      // mask resolution relative to the canvas (it's soft anyway)
  var MAX_PIXELS = 2.4e6;    // cap on canvas size (≈ 2000×1200)

  /* ---------- small helpers ---------- */

  function makeCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
  }

  function loadImage(src) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.decoding = 'async';
      img.onload = function () { resolve(img); };
      img.onerror = reject;
      img.src = src;
    });
  }

  // object-fit: cover, with optional bleed so blurred edges don't go dark
  function drawCover(ctx, img, w, h, bleed) {
    bleed = bleed || 0;
    var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    var bw = w + bleed * 2, bh = h + bleed * 2;
    var s = Math.max(bw / iw, bh / ih);
    var dw = iw * s, dh = ih * s;
    ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
  }

  var supportsFilter = (function () {
    var ctx = document.createElement('canvas').getContext('2d');
    if (!ctx || typeof ctx.filter !== 'string') return false;
    ctx.filter = 'blur(2px)';
    return ctx.filter === 'blur(2px)';
  })();

  function drawBlurred(ctx, img, w, h, radius) {
    if (supportsFilter) {
      ctx.filter = 'blur(' + radius + 'px)';
      drawCover(ctx, img, w, h, radius * 2);
      ctx.filter = 'none';
      return;
    }
    // Fallback (older Safari): shrink, then scale back up with smoothing.
    var f = Math.max(4, radius / 2);
    var small = makeCanvas(w / f, h / f);
    var sctx = small.getContext('2d');
    sctx.imageSmoothingQuality = 'high';
    drawCover(sctx, img, small.width, small.height, 1);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(small, 0, 0, w, h);
  }

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }

  /* ---------- procedural plastic (placeholder until real scans) ---------- */

  function proceduralTexture(W, H, s, seed) {
    var c = makeCanvas(W, H), g = c.getContext('2d'), rnd = mulberry32(seed);
    var diag = Math.hypot(W, H);
    g.lineCap = 'round';
    g.lineJoin = 'round';

    function wander(x, y, len, segs, turn) {
      var a = rnd() * Math.PI * 2, pts = [[x, y]], step = len / segs;
      for (var i = 0; i < segs; i++) {
        a += (rnd() - 0.5) * turn;
        x += Math.cos(a) * step;
        y += Math.sin(a) * step;
        pts.push([x, y]);
      }
      return pts;
    }
    function stroke(pts, style, width, dx, dy) {
      g.beginPath();
      g.moveTo(pts[0][0] + (dx || 0), pts[0][1] + (dy || 0));
      for (var i = 1; i < pts.length; i++) g.lineTo(pts[i][0] + (dx || 0), pts[i][1] + (dy || 0));
      g.strokeStyle = style;
      g.lineWidth = width;
      g.stroke();
    }

    // 1. broad, soft folds
    for (var i = 0; i < 8; i++) {
      var fold = wander(rnd() * W, rnd() * H, diag * (0.4 + rnd() * 0.5), 4, 0.5);
      stroke(fold, 'rgba(255,255,255,0.035)', (30 + rnd() * 70) * s);
    }

    // 2. crinkles: a thin highlight with a soft shadow just beside it
    // (creases in film are mostly straight with sharp kinks, so: few segments, small turns)
    var n = Math.round(diag / (19 * s));
    for (i = 0; i < n; i++) {
      var pts = wander(rnd() * W, rnd() * H, (40 + Math.pow(rnd(), 2) * 420) * s, 2 + (rnd() * 3 | 0), 0.55);
      stroke(pts, 'rgba(70,62,58,0.10)', 1.2 * s, 0.9 * s, 0.9 * s);
      stroke(pts, 'rgba(255,255,255,' + (0.18 + rnd() * 0.25).toFixed(3) + ')', (0.5 + rnd()) * s);
    }

    // 3. condensation drops: mostly tiny, a few bigger beads
    var m = Math.round((W * H) / (s * s) / 7000);
    for (i = 0; i < m; i++) {
      var x = rnd() * W, y = rnd() * H;
      var r = (0.7 + Math.pow(rnd(), 5) * 10) * s;
      var body = g.createRadialGradient(x, y, 0, x, y, r);
      body.addColorStop(0, 'rgba(255,255,255,0)');
      body.addColorStop(1, 'rgba(255,255,255,0.14)');
      g.fillStyle = body;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      if (r > 2.2 * s) {
        g.strokeStyle = 'rgba(40,38,36,0.16)';
        g.lineWidth = 0.8 * s;
        g.beginPath(); g.arc(x, y, r, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke();
        g.fillStyle = 'rgba(255,255,255,0.75)';
        g.beginPath(); g.arc(x - r * 0.35, y - r * 0.35, Math.max(0.6 * s, r * 0.18), 0, Math.PI * 2); g.fill();
      }
    }

    // 4. the edge of the film: a slightly lighter band past a crisp, wavy line
    var x0 = W * (0.88 + rnd() * 0.05);
    g.beginPath();
    g.moveTo(x0, -10);
    for (var yy = 0; yy <= H + 40; yy += 40 * s) {
      g.lineTo(x0 + Math.sin(yy / (180 * s) + rnd() * 0.3) * 6 * s + yy * 0.012, yy);
    }
    g.strokeStyle = 'rgba(255,255,255,0.5)';
    g.lineWidth = 1.3 * s;
    g.stroke();
    g.lineTo(W + 10, H + 40);
    g.lineTo(W + 10, -10);
    g.closePath();
    g.fillStyle = 'rgba(255,255,255,0.06)';
    g.fill();

    return c;
  }

  /* ---------- the fog layer ---------- */

  function mount(el, options) {
    var o = {};
    for (var k in DEFAULTS) o[k] = DEFAULTS[k];
    for (k in options) o[k] = options[k];

    var reduced = o.reducedMotion !== null ? o.reducedMotion
      : window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    var canvas = el.querySelector('canvas') || el.appendChild(document.createElement('canvas'));
    var ctx = canvas.getContext('2d');

    var photo = null, scan = null;
    var fog, tex, mask, mctx, brushImg;
    var W = 0, H = 0, dpr = 1, cssW = 0, cssH = 0, brushR = 0;

    var hasMask = false, maskAlpha = 1, erodeAcc = 0;
    var lastMove = 0, lastTick = 0, raf = 0;
    var visible = true, ready = false, wiped = false, destroyed = false;
    var last = null; // last pointer position, canvas px
    var down = false;

    /* build / rebuild everything that depends on size */
    function build() {
      var rect = el.getBoundingClientRect();
      cssW = rect.width; cssH = rect.height;
      if (!cssW || !cssH || !photo) return;

      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      if (cssW * cssH * dpr * dpr > MAX_PIXELS) dpr = Math.sqrt(MAX_PIXELS / (cssW * cssH));
      W = Math.round(cssW * dpr); H = Math.round(cssH * dpr);
      canvas.width = W; canvas.height = H;

      // plastic texture
      if (scan) {
        tex = makeCanvas(W, H);
        drawCover(tex.getContext('2d'), scan, W, H, 0);
      } else {
        tex = proceduralTexture(W, H, dpr, o.seed);
      }

      // fog = blurred photo + uneven milky film + texture
      fog = makeCanvas(W, H);
      var f = fog.getContext('2d');
      drawBlurred(f, photo, W, H, o.blur * dpr);
      var milk = o.milk.join(',');
      f.fillStyle = 'rgba(' + milk + ',' + o.milkOpacity + ')';
      f.fillRect(0, 0, W, H);
      // condensation gathers lower down: a touch thicker toward the bottom
      var grad = f.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, 'rgba(' + milk + ',0)');
      grad.addColorStop(1, 'rgba(' + milk + ',0.16)');
      f.fillStyle = grad;
      f.fillRect(0, 0, W, H);
      f.globalCompositeOperation = scan ? o.textureBlend : 'source-over';
      f.drawImage(tex, 0, 0);
      f.globalCompositeOperation = 'source-over';

      // wipe mask + brush
      mask = makeCanvas(W * MASK_SCALE, H * MASK_SCALE);
      mctx = mask.getContext('2d');
      hasMask = false; maskAlpha = 1;

      var minDim = Math.min(cssW, cssH);
      brushR = Math.max(42, o.brush * Math.min(1, minDim / 820)) * dpr * MASK_SCALE;
      brushImg = makeCanvas(brushR * 2, brushR * 2);
      var b = brushImg.getContext('2d');
      var bg = b.createRadialGradient(brushR, brushR, 0, brushR, brushR, brushR);
      bg.addColorStop(0, 'rgba(0,0,0,1)');
      bg.addColorStop(0.45, 'rgba(0,0,0,0.75)');
      bg.addColorStop(1, 'rgba(0,0,0,0)');
      b.fillStyle = bg;
      b.fillRect(0, 0, brushR * 2, brushR * 2);

      render();
    }

    function render() {
      if (!W) return;
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, W, H);
      ctx.drawImage(fog, 0, 0);
      if (hasMask && maskAlpha > 0) {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.globalAlpha = maskAlpha;
        ctx.drawImage(mask, 0, 0, W, H);
        ctx.globalCompositeOperation = scan ? o.textureBlend : 'source-over';
        ctx.globalAlpha = o.film;
        ctx.drawImage(tex, 0, 0);
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }

    // Multiply the mask by `keep` (0–1): used to "bake" a partial return.
    function fadeMask(keep) {
      mctx.globalCompositeOperation = 'destination-out';
      mctx.fillStyle = 'rgba(0,0,0,' + (1 - keep) + ')';
      mctx.fillRect(0, 0, mask.width, mask.height);
      mctx.globalCompositeOperation = 'source-over';
    }

    /* ---------- animation loop: only runs while there's something to animate ---------- */

    function tick(now) {
      raf = 0;
      if (!hasMask || !visible || destroyed) return;
      var dt = Math.min(100, now - (lastTick || now));
      lastTick = now;
      var idle = now - lastMove;

      if (idle < o.returnDelay) {
        // still wiping: old trails erode very slowly, so the glass never fully clears
        erodeAcc += dt;
        if (erodeAcc > 120) { fadeMask(0.965); erodeAcc = 0; }
      } else {
        var p = Math.min(1, (idle - o.returnDelay) / o.returnTime);
        maskAlpha = 1 - easeInOut(p);
        if (p >= 1) {
          mctx.clearRect(0, 0, mask.width, mask.height);
          hasMask = false;
          maskAlpha = 1;
        }
      }
      render();
      if (hasMask) raf = requestAnimationFrame(tick);
    }

    function wake() {
      if (!raf && visible && !destroyed) { lastTick = 0; raf = requestAnimationFrame(tick); }
    }

    /* ---------- wiping ---------- */

    function stamp(x, y) {
      mctx.drawImage(brushImg, x - brushR, y - brushR);
    }

    function wipeTo(cx, cy) {
      var rect = canvas.getBoundingClientRect();
      var x = (cx - rect.left) * dpr * MASK_SCALE;
      var y = (cy - rect.top) * dpr * MASK_SCALE;

      if (maskAlpha < 1) { fadeMask(maskAlpha); maskAlpha = 1; } // fog was coming back: keep what's there

      mctx.globalAlpha = 0.5;
      if (last) {
        var dx = x - last[0], dy = y - last[1];
        var dist = Math.hypot(dx, dy), step = brushR * 0.28;
        var steps = Math.max(1, Math.ceil(dist / step));
        for (var i = 1; i <= steps; i++) stamp(last[0] + dx * i / steps, last[1] + dy * i / steps);
      } else {
        stamp(x, y);
      }
      mctx.globalAlpha = 1;
      last = [x, y];

      hasMask = true;
      lastMove = performance.now();
      if (!wiped) { wiped = true; if (o.onFirstWipe) o.onFirstWipe(); }
      wake();
    }

    function onMove(e) {
      if (!ready) return;
      var wipes = e.pointerType === 'mouse' ? (o.hover || down) : down;
      if (!wipes) return;
      var list = e.getCoalescedEvents ? e.getCoalescedEvents() : null;
      if (list && list.length) for (var i = 0; i < list.length; i++) wipeTo(list[i].clientX, list[i].clientY);
      else wipeTo(e.clientX, e.clientY);
    }
    function onDown(e) {
      down = true; last = null;
      if (e.pointerType !== 'mouse') onMove(e);
    }
    function onUp() { down = false; last = null; }
    function onLeave() { last = null; }

    /* ---------- visibility & size ---------- */

    var io = 'IntersectionObserver' in window ? new IntersectionObserver(function (entries) {
      visible = entries[0].isIntersecting && !document.hidden;
      if (visible) wake();
    }) : null;
    function onVisibility() { visible = !document.hidden; if (visible) wake(); }

    var resizeTimer = 0, lastSize = '';
    var ro = 'ResizeObserver' in window ? new ResizeObserver(function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        var r = el.getBoundingClientRect(), size = Math.round(r.width) + 'x' + Math.round(r.height);
        if (size !== lastSize) { lastSize = size; build(); }
      }, 150);
    }) : null;

    /* ---------- start ---------- */

    var loads = [loadImage(o.src)];
    if (o.texture) loads.push(loadImage(o.texture).catch(function () { return null; }));

    Promise.all(loads).then(function (imgs) {
      if (destroyed) return;
      photo = imgs[0];
      scan = imgs[1] || null;
      build();
      lastSize = Math.round(cssW) + 'x' + Math.round(cssH);
      ready = true;
      if (ro) ro.observe(el);
      if (io) io.observe(el);
      document.addEventListener('visibilitychange', onVisibility);
      if (!reduced) {
        el.addEventListener('pointermove', onMove, { passive: true });
        el.addEventListener('pointerdown', onDown, { passive: true });
        el.addEventListener('pointerup', onUp, { passive: true });
        el.addEventListener('pointercancel', onUp, { passive: true });
        el.addEventListener('pointerleave', onLeave, { passive: true });
      }
      if (o.onReady) o.onReady({ reduced: reduced });
    }).catch(function () {
      // photo failed to load: leave the plain <img> showing, no fog
      el.classList.add('fog-failed');
    });

    return {
      destroy: function () {
        destroyed = true;
        if (raf) cancelAnimationFrame(raf);
        if (ro) ro.disconnect();
        if (io) io.disconnect();
        document.removeEventListener('visibilitychange', onVisibility);
        el.removeEventListener('pointermove', onMove);
        el.removeEventListener('pointerdown', onDown);
        el.removeEventListener('pointerup', onUp);
        el.removeEventListener('pointercancel', onUp);
        el.removeEventListener('pointerleave', onLeave);
      }
    };
  }

  window.Fog = { mount: mount };
})();
