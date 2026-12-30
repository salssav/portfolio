/*
 * fog.js — "behind the plastic"
 *
 * A foggy, translucent film over a photo. The visitor wipes it away with the
 * cursor (or a finger), and it slowly comes back when they stop.
 *
 *   Fog.mount(element, { media: element.querySelector('img, video') })
 *
 * Works with a photo (<img>) or a video (<video>: .mp4, .mov, .webm).
 * Keep that element inside the fogged element: it carries the alt text
 * (or aria-label) and still shows if JavaScript fails. Once the fog is ready the element gets
 * the class "fog-ready", and the photo is drawn on canvas instead, so it can
 * be treated (see js/ethereal.js and the `paint` option).
 *
 * Layers, bottom to top:
 *   base    the photo, sharp, with any treatment            (once; every frame for video)
 *   fog     base blurred + milky film (+ optional scan)      (once; every frame for video)
 *   mask    where the fog has been wiped                     (low-res, soft)
 *   visible canvas = fog − mask, drawn over base.
 */
(function () {
  'use strict';

  var DEFAULTS = {
    media: null,             // the <img> or <video> under the fog (or give src for a photo)
    src: null,               // photo url, if there's no media element
    focus: [0.5, 0.5],       // which point of the photo stays in frame when cropped (0–1, 0–1)
    paint: null,             // function (ctx, img, w, h, info) that draws the treated photo; null = plain
    texture: null,           // optional url of a scanned plastic/resin texture, laid on the fog
    textureBlend: 'screen',
    film: 0.3,               // how much of that texture stays after wiping (0–1)
    blur: 22,                // fog blur, css px
    milk: [236, 233, 228],   // colour of the film
    milkOpacity: 0.44,       // how thick the fog is (0–1)
    milkOpacityMobile: null, // thicker fog on phones (portrait, under 700px wide); null = same as milkOpacity
    rotateToFit: false,      // turn a landscape photo/video a quarter on a portrait screen (and back), so it fills it:
                             // 'left' (counter-clockwise, also true) or 'right' (clockwise)
    brush: 95,               // brush radius, css px (scaled down on small screens); with fingers: half the hand's width
    brushShape: 'fingers',   // 'fingers' = streaks like a hand wiping a cold window, 'round' = a soft circle
    fingers: 4,              // how many fingers (mouse); a touch screen wipes with the one real finger
    palm: 0.14,              // how much the palm thins the fog between the fingers (0–1)
    framing: null,           // per background, on phones: { 'photo.jpg': { lower: 0.2 } } moves that photo down
                             // by 20% of the screen; the gap above fades into the fog colour
    fingerStrength: 0.3,     // mouse: how much fog each finger clears per step (0–1)
    fingerEdge: 0.55,        // softness of a finger track's edge (0.2 = crisp, like a real wipe; 0.6 = soft)
    handSize: 1.15,          // the hand: each finger's size (1 = the base finger)
    handSpread: 1.9,         // the hand: distance between fingers, in finger radii (lower = closer together)
    handStrokes: true,       // the hand wipes in short strokes (press, smear, lift) instead of one endless line
    oneFinger: false,        // true: the mouse wipes with one finger too, the same as a touch screen
    drips: 0,                // drops of water running down from the tracks: 0 = none, 1 = a few, 2 = lots
    touchSize: 1.4,          // touch screens: the finger's size, compared with one mouse finger
    touchStrength: 0.39,     // touch screens: how much fog each touch clears (0–1)
    returnDelay: 900,        // ms of stillness before the fog starts coming back
    returnTime: 4200,        // ms for it to fully come back
    fadeTime: 2800,          // ms for one photo/video to melt into the next (setMedia)
    hover: true,             // mouse wipes on hover; touch/pen always wipe on drag
    reducedMotion: null,     // null = follow the OS setting
    onReady: null,
    onFirstWipe: null
  };

  var FINGER_STEP = 0.35;    // stamp spacing along a stroke, in finger radii
  var MASK_SCALE = 0.5;      // mask resolution relative to the canvas (it's soft anyway)
  var MAX_PIXELS = 2.4e6;    // cap on canvas size (≈ 2000×1200)
  var VIDEO_PIXELS = 1.2e6;  // video repaints every frame, so it gets a smaller cap
  var VIDEO_FOG_SCALE = 0.3; // …and its fog (blurry anyway) is drawn at 30% size

  /* ---------- helpers (also used by ethereal.js) ---------- */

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

  // resolve once a video has its first frame, and start it (muted, looping, inline)
  function loadVideo(video) {
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    return new Promise(function (resolve, reject) {
      if (video.readyState >= 2) return resolve(video);
      if (video.error) return reject(video.error);
      video.addEventListener('loadeddata', function () { resolve(video); }, { once: true });
      video.addEventListener('error', function () { reject(video.error); }, { once: true });
      if (video.preload === 'none') video.preload = 'auto';
    });
  }

  // A photo put in a <video> tag (or a video in an <img>) can't play: swap in the right tag.
  var VIDEO_FILE = /\.(mp4|mov|m4v|webm|ogv)(\?|#|$)/i;
  var IMAGE_FILE = /\.(jpe?g|png|gif|webp|avif|svg)(\?|#|$)/i;
  function fixMediaTag(el) {
    if (!el) return el;
    var src = el.getAttribute('src') || '';
    var swap = null;
    if (el.tagName === 'VIDEO' && IMAGE_FILE.test(src)) {
      swap = document.createElement('img');
      swap.alt = el.getAttribute('aria-label') || '';
    } else if (el.tagName === 'IMG' && VIDEO_FILE.test(src)) {
      swap = document.createElement('video');
      swap.setAttribute('aria-label', el.alt || '');
      swap.autoplay = swap.muted = swap.loop = true;
      swap.setAttribute('playsinline', '');
    }
    if (!swap) return el;
    swap.className = el.className;
    swap.src = src;
    el.parentNode.replaceChild(swap, el);
    return swap;
  }

  // natural size of an image, video or canvas
  function sizeOf(src) {
    return [src.naturalWidth || src.videoWidth || src.width, src.naturalHeight || src.videoHeight || src.height];
  }

  // object-fit: cover around a focus point, with optional bleed so blurred edges don't go dark
  function drawCover(ctx, src, w, h, bleed, focus) {
    bleed = bleed || 0;
    focus = focus || [0.5, 0.5];
    var size = sizeOf(src), iw = size[0], ih = size[1];
    var bw = w + bleed * 2, bh = h + bleed * 2;
    var s = Math.max(bw / iw, bh / ih);
    var dw = iw * s, dh = ih * s;
    var x = Math.min(-bleed, Math.max(w + bleed - dw, w / 2 - dw * focus[0]));
    var y = Math.min(-bleed, Math.max(h + bleed - dh, h / 2 - dh * focus[1]));
    ctx.drawImage(src, x, y, dw, dh);
  }

  var supportsFilter = (function () {
    var ctx = document.createElement('canvas').getContext('2d');
    if (!ctx || typeof ctx.filter !== 'string') return false;
    ctx.filter = 'blur(2px)';
    return ctx.filter === 'blur(2px)';
  })();

  // draw `src` (same size as the target) blurred by `radius` px
  function drawBlurred(ctx, src, w, h, radius) {
    if (supportsFilter) {
      ctx.filter = 'blur(' + radius + 'px)';
      drawCover(ctx, src, w, h, radius * 2);
      ctx.filter = 'none';
      return;
    }
    // Safari (iPhone included) has no canvas filters: shrink in halves, blur the small copy, scale back up
    var small = softCopy(src, w, h, radius);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(small, 0, 0, w, h);
  }

  // A small, blurred copy of `src` scaled to w×h: blurring `radius` px at that size.
  // Three box blurs in a row look the same as a gaussian blur; done on the small copy, so it's cheap.
  var halves = [], softCanvas = null;
  function softCopy(src, w, h, radius) {
    var f = Math.max(1, radius / 2.5);
    var sw = Math.max(1, Math.round(w / f)), sh = Math.max(1, Math.round(h / f));
    var cur = src, cw = src.videoWidth || src.naturalWidth || src.width, ch = src.videoHeight || src.naturalHeight || src.height;
    for (var i = 0; cw / 2 > sw && ch / 2 > sh; i++) {
      cw = Math.round(cw / 2); ch = Math.round(ch / 2);
      var hc = halves[i] || (halves[i] = makeCanvas(cw, ch));
      if (hc.width !== cw || hc.height !== ch) { hc.width = cw; hc.height = ch; }
      var hx = hc.getContext('2d');
      hx.clearRect(0, 0, cw, ch);
      hx.drawImage(cur, 0, 0, cw, ch);
      cur = hc;
    }
    if (!softCanvas) softCanvas = makeCanvas(sw, sh);
    if (softCanvas.width !== sw || softCanvas.height !== sh) { softCanvas.width = sw; softCanvas.height = sh; }
    var sx = softCanvas.getContext('2d');
    sx.clearRect(0, 0, sw, sh);
    sx.imageSmoothingQuality = 'high';
    sx.drawImage(cur, 0, 0, sw, sh);
    var r = Math.max(1, Math.round(radius / f * 0.8));
    try {
      var img = sx.getImageData(0, 0, sw, sh);
      boxBlur(img.data, sw, sh, r); boxBlur(img.data, sw, sh, r); boxBlur(img.data, sw, sh, r);
      sx.putImageData(img, 0, 0);
    } catch (e) { /* pixels can't be read (page opened from a file): the shrunk copy is still soft */ }
    return softCanvas;
  }

  // one box blur, across then down; colours are weighted by alpha so see-through parts don't darken
  var tmpRow = null;
  function boxBlur(d, w, h, r) {
    var n = w * h, i, p;
    for (i = 0; i < n; i++) { p = i * 4; var al = d[p + 3] / 255; d[p] *= al; d[p + 1] *= al; d[p + 2] *= al; }
    var len = Math.max(w, h) * 4;
    if (!tmpRow || tmpRow.length < len) tmpRow = new Float32Array(len);
    pass(d, w, h, r, 4, w * 4);    // across
    pass(d, h, w, r, w * 4, 4);    // down
    for (i = 0; i < n; i++) { p = i * 4; var a2 = d[p + 3]; if (a2) { var k = 255 / a2; d[p] *= k; d[p + 1] *= k; d[p + 2] *= k; } }
  }
  function pass(d, len, lines, r, step, lineStep) {
    var div = 2 * r + 1, row = tmpRow;
    for (var l = 0; l < lines; l++) {
      var base = l * lineStep;
      for (var c = 0; c < 4; c++) {
        var sum = 0, j;
        for (j = -r; j <= r; j++) sum += d[base + Math.min(len - 1, Math.max(0, j)) * step + c];
        for (j = 0; j < len; j++) {
          row[j * 4 + c] = sum / div;
          sum += d[base + Math.min(len - 1, j + r + 1) * step + c] - d[base + Math.max(0, j - r) * step + c];
        }
      }
      for (j = 0; j < len * 4; j++) d[base + (j >> 2) * step + (j & 3)] = row[j];
    }
  }

  function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }

  /* ---------- the fog layer ---------- */

  function mount(el, options) {
    var o = {};
    for (var k in DEFAULTS) o[k] = DEFAULTS[k];
    for (k in options) o[k] = options[k];

    var reduced = o.reducedMotion !== null ? o.reducedMotion
      : window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    var canvas = el.querySelector('[data-fog]');
    if (!canvas) { canvas = document.createElement('canvas'); canvas.setAttribute('aria-hidden', 'true'); el.appendChild(canvas); }
    var baseCanvas = el.querySelector('[data-fog-base]');
    if (!baseCanvas) { baseCanvas = document.createElement('canvas'); baseCanvas.setAttribute('aria-hidden', 'true'); el.insertBefore(baseCanvas, canvas); }
    var ctx = canvas.getContext('2d');
    var bctx = baseCanvas.getContext('2d');

    var media = fixMediaTag(o.media || null);
    var isVideo = media && media.tagName === 'VIDEO';
    var live = false;        // a playing video: repaint every frame
    var VS = 1;              // size of the fog canvases relative to the base
    var MS = MASK_SCALE;     // size of the mask relative to the base
    var lastFrame = -1;
    var fading = false, fadeStart = 0, prevVisible = null; // crossfade between photos (setMedia)

    var photo = null, scan = null;
    var fog, fctx, tex, mask, mctx, brushImg, fingerImg, fingerR = 0;
    var tipsDone = false;   // fingertip prints made for this stroke
    var handImgs = [], handPh = [];   // per-finger brushes; this stroke's random phases
    var strokeAt = 0, strokeLen = 1, strokeShift = 0;   // where this stroke began, its length, its sideways shift
    var dirX = 1, dirY = 0, travel = 0; // smoothed direction of the hand, and distance moved
    var W = 0, H = 0, FW = 0, FH = 0, dpr = 1, cssW = 0, cssH = 0, brushR = 0;

    var hasMask = false, maskAlpha = 1, erodeAcc = 0;
    var lastMove = 0, lastTick = 0, raf = 0;
    var visible = true, ready = false, wiped = false, destroyed = false;
    var last = null; // last pointer position, mask px
    var down = false;
    var pointerType = 'mouse';

    /* build / rebuild everything that depends on size */
    function build() {
      var rect = el.getBoundingClientRect();
      cssW = rect.width; cssH = rect.height;
      if (!cssW || !cssH || !photo) return;

      var cap = live ? VIDEO_PIXELS : MAX_PIXELS;
      VS = live ? VIDEO_FOG_SCALE : 1;
      MS = live ? VIDEO_FOG_SCALE : MASK_SCALE;
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      if (cssW * cssH * dpr * dpr > cap) dpr = Math.sqrt(cap / (cssW * cssH));
      W = Math.round(cssW * dpr); H = Math.round(cssH * dpr);
      FW = Math.max(1, Math.round(W * VS)); FH = Math.max(1, Math.round(H * VS));
      baseCanvas.width = W; baseCanvas.height = H;
      canvas.width = FW; canvas.height = FH;

      // optional scanned texture
      tex = null;
      if (scan) {
        tex = makeCanvas(FW, FH);
        drawCover(tex.getContext('2d'), scan, FW, FH, 0);
      }

      fog = makeCanvas(FW, FH);
      fctx = fog.getContext('2d');
      paintFrame();

      // wipe mask + brush
      mask = makeCanvas(W * MS, H * MS);
      mctx = mask.getContext('2d');
      hasMask = false; maskAlpha = 1;

      var minDim = Math.min(cssW, cssH);
      var fingersMode = o.brushShape === 'fingers';
      brushR = Math.max(fingersMode ? 30 : 42, o.brush * Math.min(1, minDim / 820)) * dpr * MS;
      fingerR = Math.max(3, brushR * 0.34);
      fingerImg = fingersMode ? makeFingerBrush(fingerR) : null;
      handImgs = [];                           // each finger of the hand smears its own streaks
      if (fingersMode) for (var hi = 0; hi < Math.max(1, o.fingers | 0); hi++) handImgs.push(makeFingerBrush(fingerR));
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

    // the sharp (treated) photo or video frame, and the fog made from it
    // Landscape media on a portrait screen (or the reverse): with rotateToFit,
    // turn it a quarter so it fills the screen instead of showing a thin slice.
    var rotCanvas = null;
    function sourceFor(media) {
      if (!o.rotateToFit) return media;
      var size = sizeOf(media), iw = size[0], ih = size[1];
      if (!iw || !ih || iw === ih || (iw > ih) === (W > H)) return media;
      // only as big as the screen needs, so a video can do this every frame
      var s = Math.min(1, Math.max(W / ih, H / iw));
      var rw = Math.round(ih * s), rh = Math.round(iw * s);
      if (!rotCanvas) rotCanvas = makeCanvas(rw, rh);
      if (rotCanvas.width !== rw || rotCanvas.height !== rh) { rotCanvas.width = rw; rotCanvas.height = rh; }
      var r = rotCanvas.getContext('2d');
      r.setTransform(1, 0, 0, 1, 0, 0);
      if (o.rotateToFit === 'right') { r.translate(rw, 0); r.rotate(Math.PI / 2); }   // clockwise
      else { r.translate(0, rh); r.rotate(-Math.PI / 2); }                           // counter-clockwise
      r.drawImage(media, 0, 0, rh, rw);
      return rotCanvas;
    }

    // a phone held upright
    function isPhone() { return cssW < 700 && cssH > cssW; }

    // the framing set for the current background (by file name), if any
    function framingFor(media) {
      if (!o.framing || !isPhone()) return null;
      var url = media.currentSrc || media.src || '';
      var name = decodeURIComponent(url.split('?')[0].split('/').pop() || '');
      return o.framing[name] || null;
    }

    // move the picture down by `lower` of the screen; above it, the fog colour fades in
    var frameCanvas = null;
    function lowered(src, lower) {
      if (!frameCanvas) frameCanvas = makeCanvas(W, H);
      if (frameCanvas.width !== W || frameCanvas.height !== H) { frameCanvas.width = W; frameCanvas.height = H; }
      var f = frameCanvas.getContext('2d'), dy = Math.round(H * lower);
      f.setTransform(1, 0, 0, 1, 0, 0);
      f.clearRect(0, 0, W, H);
      f.translate(0, dy);
      drawCover(f, src, W, H, 0, o.focus);
      f.setTransform(1, 0, 0, 1, 0, 0);
      var milk = o.milk.join(',');
      f.fillStyle = 'rgb(' + milk + ')';        // the gap: solid fog colour…
      f.fillRect(0, 0, W, dy);
      var fade = Math.round(H * 0.18);             // …melting into the photo below it
      var g = f.createLinearGradient(0, dy, 0, dy + fade);
      [[0, 1], [0.25, 0.8], [0.5, 0.45], [0.75, 0.15], [1, 0]].forEach(function (st) {
        g.addColorStop(st[0], 'rgba(' + milk + ',' + st[1] + ')');
      });
      f.fillStyle = g;
      f.fillRect(0, dy, W, fade);
      return frameCanvas;
    }

    function milkFor() {
      var phone = isPhone();
      return phone && o.milkOpacityMobile != null ? o.milkOpacityMobile : o.milkOpacity;
    }

    function paintFrame() {
      bctx.globalCompositeOperation = 'source-over';
      bctx.globalAlpha = 1;
      bctx.clearRect(0, 0, W, H);
      var src = sourceFor(photo);
      var framing = framingFor(photo);
      if (framing && framing.lower > 0) src = lowered(src, framing.lower);
      if (o.paint) o.paint(bctx, src, W, H, { dpr: dpr, focus: o.focus, live: live });
      else drawCover(bctx, src, W, H, 0, o.focus);

      // fog = the same image, blurred, under an uneven milky film
      fctx.globalCompositeOperation = 'source-over';
      fctx.clearRect(0, 0, FW, FH);
      drawBlurred(fctx, baseCanvas, FW, FH, o.blur * dpr * VS);
      var milk = o.milk.join(',');
      fctx.fillStyle = 'rgba(' + milk + ',' + milkFor() + ')';
      fctx.fillRect(0, 0, FW, FH);
      // condensation gathers lower down: a touch thicker toward the bottom
      var grad = fctx.createLinearGradient(0, 0, 0, FH);
      grad.addColorStop(0, 'rgba(' + milk + ',0)');
      grad.addColorStop(1, 'rgba(' + milk + ',0.16)');
      fctx.fillStyle = grad;
      fctx.fillRect(0, 0, FW, FH);
      if (tex) {
        fctx.globalCompositeOperation = o.textureBlend;
        fctx.drawImage(tex, 0, 0);
        fctx.globalCompositeOperation = 'source-over';
      }
    }

    function render() {
      if (!W) return;
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, FW, FH);
      ctx.drawImage(fog, 0, 0);
      if (hasMask && maskAlpha > 0) {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.globalAlpha = maskAlpha;
        ctx.drawImage(mask, 0, 0, FW, FH);
        if (tex && o.film > 0) {
          ctx.globalCompositeOperation = o.textureBlend;
          ctx.globalAlpha = o.film;
          ctx.drawImage(tex, 0, 0);
        }
      }
      // switching to a new photo: melt from what was on screen to the new state
      if (fading) {
        var t = Math.min(1, (performance.now() - fadeStart) / o.fadeTime), e = easeInOut(t);
        ctx.globalCompositeOperation = 'destination-in';   // new state × e
        ctx.globalAlpha = 1;
        ctx.fillStyle = 'rgba(0,0,0,' + e + ')';
        ctx.fillRect(0, 0, FW, FH);
        ctx.globalCompositeOperation = 'lighter';          // + old state × (1 − e)
        ctx.globalAlpha = 1 - e;
        ctx.drawImage(prevVisible, 0, 0, FW, FH);
        if (t >= 1) { fading = false; prevVisible = null; }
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
      if ((!hasMask && !live && !fading) || !visible || destroyed) return;
      var dt = Math.min(100, now - (lastTick || now));
      lastTick = now;
      var idle = now - lastMove;

      // video: repaint only when it has moved on to a new frame
      if (live && photo.currentTime !== lastFrame) {
        lastFrame = photo.currentTime;
        paintFrame();
      }

      if (hasMask && maskAlpha >= 1) runDrips(dt);

      if (!hasMask) {
        // nothing wiped: just the fogged video
      } else if (idle < o.returnDelay) {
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
          drips.length = 0;
        }
      }
      render();
      if (hasMask || live || fading) raf = requestAnimationFrame(tick);
    }

    function wake() {
      if (!raf && visible && !destroyed) { lastTick = 0; raf = requestAnimationFrame(tick); }
    }

    /* ---------- wiping ---------- */

    // A finger pad: a soft oval, slightly longer along the stroke, with fine
    // water streaks running along it (they vary across the finger's width only,
    // so when it's dragged they smear into lines, as on a real window).
    function makeFingerBrush(r) {
      var size = Math.ceil(r * 2), c = makeCanvas(size, size), g = c.getContext('2d');
      var img = g.createImageData(size, size), d = img.data;
      var p1 = Math.random() * 6, p2 = Math.random() * 6, p3 = Math.random() * 6;
      var rx = r * 1.15, ry = r;
      for (var y = 0; y < size; y++) {
        var v = y - r;
        var n = 0.5 + 0.5 * (Math.sin(v * 0.9 + p1) * 0.5 + Math.sin(v * 2.3 + p2) * 0.3 + Math.sin(v * 0.37 + p3) * 0.2);
        var streak = 0.4 + 0.6 * Math.pow(n, 0.7);
        for (var x = 0; x < size; x++) {
          var u = x - r;
          var dist = Math.sqrt((u / rx) * (u / rx) + (v / ry) * (v / ry));
          var fall = Math.min(1, Math.max(0, (1 - dist) / o.fingerEdge));
          fall = fall * fall * (3 - 2 * fall); // smoothstep
          d[(y * size + x) * 4 + 3] = Math.round(255 * fall * streak);
        }
      }
      g.putImageData(img, 0, 0);
      return c;
    }

    function stamp(x, y) {
      mctx.drawImage(brushImg, x - brushR, y - brushR);
    }

    function stampFinger(x, y, angle, scale, alpha, img) {
      mctx.save();
      mctx.globalAlpha = alpha;
      mctx.translate(x, y);
      mctx.rotate(angle);
      mctx.scale(scale, scale);
      mctx.drawImage(img || fingerImg, -fingerR, -fingerR);
      mctx.restore();
    }

    function smooth(a, b, t) { t = Math.min(1, Math.max(0, (t - a) / (b - a))); return t * t * (3 - 2 * t); }

    // a slow, uneven wave between -1 and 1
    function wave(t, p) { return Math.sin(t + p) * 0.6 + Math.sin(t * 2.31 + p * 1.7) * 0.4; }

    // real fingers aren't the same width: the little finger (first) narrowest, the middle one widest
    function fingerSize(i, n) {
      if (n === 4) return [0.74, 0.94, 1.0, 0.92][i];
      if (n === 3) return [0.86, 1.0, 0.92][i];
      if (n === 5) return [0.7, 0.9, 1.0, 0.94, 1.05][i];
      var c = n > 1 ? Math.abs(i - (n - 1) / 2) / ((n - 1) / 2) : 0;
      return 1 - c * 0.18;
    }

    // a fingertip pressed flat on the glass: a round clear print where the stroke starts
    function stampTip(x, y, scale, alpha, img) {
      mctx.save();
      mctx.globalAlpha = alpha;
      mctx.translate(x, y);
      mctx.scale(scale * 0.95, scale * 1.05);
      mctx.drawImage(img || fingerImg, -fingerR, -fingerR);
      mctx.restore();
    }

    /* drops of water: gather on the lower edge of a track, wait a moment, then run down */
    var drips = [], DRIP_MAX = 40;
    function seedDrip(x, y, px, py, r) {
      if (!o.drips || drips.length >= DRIP_MAX) return;
      if (Math.random() > 0.012 * o.drips) return;
      var side = py >= 0 ? 1 : -1;            // the edge of the track that faces down
      if (Math.abs(py) < 0.25) return;        // a track running straight down has no lower edge
      var k = dpr * MS;
      drips.push({
        x: x + px * side * r * 0.8, y: y + py * side * r * 0.8,
        wait: 250 + Math.random() * 700,
        len: (35 + Math.random() * 110) * k, done: 0,
        speed: (45 + Math.random() * 70) * k,  // px per second, slowing as it runs
        w: (1.3 + Math.random() * 1.5) * k,
        wob: Math.random() * 6
      });
    }
    function runDrips(dt) {
      if (!drips.length) return;
      mctx.save();
      mctx.lineCap = 'round';
      mctx.fillStyle = mctx.strokeStyle = '#000';
      for (var i = drips.length - 1; i >= 0; i--) {
        var d = drips[i];
        if (d.wait > 0) { d.wait -= dt; continue; }
        var left = 1 - d.done / d.len;
        var step = Math.min(d.len - d.done, d.speed * Math.sqrt(left) * dt / 1000 + 0.05);
        var nx = d.x + Math.sin(d.wob + d.done * 0.15) * 0.08 * step, ny = d.y + step;
        mctx.globalAlpha = 0.55;
        mctx.lineWidth = d.w * (0.55 + 0.45 * left);   // the trail thins as the drop runs out of water
        mctx.beginPath(); mctx.moveTo(d.x, d.y); mctx.lineTo(nx, ny); mctx.stroke();
        d.x = nx; d.y = ny; d.done += step;
        if (d.done >= d.len - 0.01) {                  // stops: a bead at the end
          mctx.globalAlpha = 0.8;
          mctx.beginPath(); mctx.arc(d.x, d.y, d.w * 1.2, 0, Math.PI * 2); mctx.fill();
          drips.splice(i, 1);
        }
      }
      mctx.restore();
    }

    // the hand at one point of the stroke: fingers side by side across the
    // direction of travel, middle ones reaching a little further, plus the palm
    function stampHand(x, y, single) {
      var angle = Math.atan2(dirY, dirX);
      var px = -dirY, py = dirX; // across the stroke
      var first = !tipsDone;                 // the first step of a stroke: fingertips pressed onto the glass
      tipsDone = true;
      if (single) {
        if (first) stampTip(x, y, o.touchSize, Math.min(1, o.touchStrength * 1.5));
        stampFinger(x, y, angle, o.touchSize, o.touchStrength);
        seedDrip(x, y, px, py, fingerR * o.touchSize);
        return;
      }
      // A real hand isn't a rake: the fingers spread and close as it moves, each presses
      // differently (the little finger lightly, now and then lifting off), and the tracks swell and thin.
      var n = Math.max(1, o.fingers | 0);
      // a hand wipes in strokes: press, smear, lift off, press again a little further on
      if (first || (o.handStrokes && travel - strokeAt >= strokeLen)) {
        strokeAt = travel;
        strokeLen = fingerR * n * o.handSpread * (1.4 + Math.random() * 1.4);
        strokeShift = (Math.random() - 0.5) * fingerR * o.handSpread * 0.9;
        handPh = []; for (var q = 0; q < 24; q++) handPh.push(Math.random() * 6.283);
      }
      var sT = (travel - strokeAt) / strokeLen;        // 0 → 1 through this stroke
      var env = o.handStrokes ? smooth(0, 0.12, sT) * (1 - smooth(0.7, 1, sT)) : 1; // pressing in … lifting off
      var T = travel / fingerR;                        // how far the hand has gone, in finger widths
      var gap = fingerR * o.handSize * o.handSpread * (1 + 0.22 * wave(T * 0.04, handPh[0])); // the hand opens and closes
      for (var i = 0; i < n; i++) {
        var c = i - (n - 1) / 2;
        var edge = n > 1 ? Math.abs(c) / ((n - 1) / 2) : 0;   // 0 middle → 1 outer finger
        var across = c * gap + wave(T * 0.06, handPh[1 + i]) * gap * 0.16; // each finger drifts on its own
        var along = -edge * edge * gap * 0.55;                  // middle fingers lead
        var size = o.handSize * fingerSize(i, n) * (1 + 0.14 * wave(T * 0.11, handPh[6 + i]))
          * (0.94 + Math.random() * 0.12);                      // a little ragged at the edges
        var press = 0.7 + 0.3 * wave(T * 0.07, handPh[11 + i]); // patchy: pressing harder, then lighter
        if (wave(T * 0.035, handPh[18 + (i % 6)]) < -0.8) press *= 0.35; // now and then a finger nearly lifts off
        if (i === 0 && n > 2) {                                  // the little finger: light, and it lifts off now and then
          press *= 0.7;
          if (wave(T * 0.05, handPh[16]) < -0.45) press *= 0.25;
        }
        across += strokeShift;
        var fx = x + px * across + dirX * along, fy = y + py * across + dirY * along;
        var img = handImgs[i] || fingerImg;
        if (first) stampTip(fx, fy, size, Math.min(1, o.fingerStrength * 1.4 * press), img);
        // as the fingers lift they narrow to the tip and clear less
        stampFinger(fx, fy, angle, size * (0.75 + 0.25 * env), o.fingerStrength * press * (0.1 + 0.9 * env), img);
        seedDrip(fx, fy, px, py, fingerR * size);
      }
      if (o.palm > 0) {
        // spread over the stamps that land on one spot, so it's the same however fast you move
        mctx.globalAlpha = Math.min(1, o.palm * FINGER_STEP * fingerR / (2 * brushR));
        stamp(x - dirX * gap * 1.4, y - dirY * gap * 1.4);
      }
    }

    function wipeTo(cx, cy) {
      var rect = canvas.getBoundingClientRect();
      var x = (cx - rect.left) / rect.width * mask.width;
      var y = (cy - rect.top) / rect.height * mask.height;

      if (maskAlpha < 1) { fadeMask(maskAlpha); maskAlpha = 1; } // fog was coming back: keep what's there

      if (fingerImg) {
        // fingers: only once there's a direction to drag them in
        if (last) {
          var fx = x - last[0], fy = y - last[1], fd = Math.hypot(fx, fy);
          if (fd < Math.max(0.5, fingerR * 0.3)) { lastMove = performance.now(); return; } // tiny jitters wait until they add up, so the hand doesn't spin
          // smooth the direction so the hand turns gently instead of jittering
          dirX += (fx / fd - dirX) * 0.35; dirY += (fy / fd - dirY) * 0.35;
          var dl = Math.hypot(dirX, dirY) || 1; dirX /= dl; dirY /= dl;
          var fsteps = Math.max(1, Math.ceil(fd / (fingerR * FINGER_STEP)));
          for (var j = 1; j <= fsteps; j++) {
            travel += fd / fsteps;
            stampHand(last[0] + fx * j / fsteps, last[1] + fy * j / fsteps, o.oneFinger || pointerType !== 'mouse');
          }
          mctx.globalAlpha = 1;
        }
      } else {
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
      }
      last = [x, y];

      hasMask = true;
      lastMove = performance.now();
      if (!wiped) { wiped = true; if (o.onFirstWipe) o.onFirstWipe(); }
      wake();
    }

    function onMove(e) {
      if (!ready) return;
      pointerType = e.pointerType || 'mouse';
      var wipes = pointerType === 'mouse' ? (o.hover || down) : down;
      if (!wipes) return;
      var list = e.getCoalescedEvents ? e.getCoalescedEvents() : null;
      if (list && list.length) for (var i = 0; i < list.length; i++) wipeTo(list[i].clientX, list[i].clientY);
      else wipeTo(e.clientX, e.clientY);
    }
    function onDown(e) {
      down = true; last = null; travel = 0; tipsDone = false; strokeAt = 0;
      if (e.pointerType !== 'mouse') onMove(e);
    }
    function onUp() { down = false; last = null; travel = 0; tipsDone = false; strokeAt = 0; }
    function onLeave() { last = null; travel = 0; tipsDone = false; strokeAt = 0; }

    /* ---------- visibility & size ---------- */

    var io = 'IntersectionObserver' in window ? new IntersectionObserver(function (entries) {
      visible = entries[0].isIntersecting && !document.hidden;
      syncPlayback();
    }) : null;
    function onVisibility() { visible = !document.hidden; syncPlayback(); }
    function syncPlayback() {
      if (live) {
        if (visible) { var p = photo.play(); if (p && p.catch) p.catch(function () {}); }
        else photo.pause();
      }
      if (visible) wake();
    }

    var resizeTimer = 0, lastSize = '';
    var ro = 'ResizeObserver' in window ? new ResizeObserver(function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        var r = el.getBoundingClientRect(), size = Math.round(r.width) + 'x' + Math.round(r.height);
        if (size !== lastSize) { lastSize = size; build(); }
      }, 150);
    }) : null;

    /* ---------- start ---------- */

    var first;
    if (isVideo) first = loadVideo(media);
    else if (media && media.complete && media.naturalWidth) first = Promise.resolve(media);
    else if (media && media.tagName === 'IMG' && !media.getAttribute('src')) {
      first = Promise.reject(new Error('no src'));
    } else if (media && media.tagName === 'IMG') {
      // wait for the page's own image (if it fails and the page swaps in another, wait for that one)
      first = new Promise(function (resolve) {
        media.addEventListener('load', function () { resolve(media); }, { once: true });
      });
    }
    else first = loadImage(o.src || (media && (media.currentSrc || media.src)));
    var loads = [first];
    if (o.texture) loads.push(loadImage(o.texture).catch(function () { return null; }));

    Promise.all(loads).then(function (imgs) {
      if (destroyed) return;
      photo = imgs[0];
      scan = imgs[1] || null;
      if (isVideo) {
        if (reduced) photo.pause();           // reduced motion: a still, softly fogged frame
        else {
          live = true;
          var p = photo.play();
          if (p && p.catch) p.catch(function () {}); // autoplay refused: we still show the first frame
        }
      }
      build();
      el.classList.add('fog-ready');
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
      if (live) wake();
      if (o.onReady) o.onReady({ reduced: reduced, video: isVideo });
    }).catch(function () {
      // photo failed to load: leave the plain <img> showing, no fog
      el.classList.add('fog-failed');
    });

    function copyOf(src) {
      var c = makeCanvas(src.width, src.height);
      c.getContext('2d').drawImage(src, 0, 0);
      return c;
    }

    // Change the photo/video under the fog. The new one loads in the
    // background; then the window mists over again while it melts in.
    function setMedia(src) {
      if (!ready || destroyed) return Promise.resolve(false);
      var label = media.getAttribute('alt') || media.getAttribute('aria-label') || '';
      var next;
      if (VIDEO_FILE.test(src)) {
        next = document.createElement('video');
        next.setAttribute('aria-label', label);
        next.preload = 'auto';
      } else {
        next = document.createElement('img');
        next.alt = label;
        next.decoding = 'async';
      }
      next.className = media.className;
      next.src = src;
      el.insertBefore(next, media); // hidden like the current one (the canvas shows it)

      var loading = next.tagName === 'VIDEO' ? loadVideo(next)
        : (next.decode ? next.decode().then(function () { return next; }) : loadImage(src));

      return loading.then(function () {
        if (destroyed) return false;
        // what's on screen right now, to fade away from
        prevVisible = copyOf(canvas);
        var prevBase = copyOf(baseCanvas);
        prevBase.className = 'hero__base';
        prevBase.setAttribute('aria-hidden', 'true');
        prevBase.style.transition = 'opacity ' + o.fadeTime + 'ms cubic-bezier(0.45, 0, 0.55, 1)';
        el.insertBefore(prevBase, baseCanvas.nextSibling);

        // swap the media
        var old = media;
        if (old.tagName === 'VIDEO') { old.pause(); old.removeAttribute('src'); old.load(); }
        old.parentNode.removeChild(old);
        media = photo = next;
        isVideo = next.tagName === 'VIDEO';
        live = isVideo && !reduced;
        if (live) { var p = next.play(); if (p && p.catch) p.catch(function () {}); }
        else if (isVideo) next.pause();
        lastFrame = -1;

        build();          // paints the new photo + fresh fog (wiped spots mist over)
        fading = true;
        fadeStart = performance.now();
        wake();
        requestAnimationFrame(function () { prevBase.style.opacity = '0'; });
        setTimeout(function () { if (prevBase.parentNode) prevBase.parentNode.removeChild(prevBase); }, o.fadeTime + 100);
        return true;
      }).catch(function () {
        if (next.parentNode) next.parentNode.removeChild(next); // couldn't load: keep the current one
        return false;
      });
    }

    return {
      setMedia: setMedia,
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

  window.Fog = {
    mount: mount,
    // shared with ethereal.js
    makeCanvas: makeCanvas,
    drawCover: drawCover,
    drawBlurred: drawBlurred,
    supportsFilter: supportsFilter,
    softCopy: softCopy
  };
})();
