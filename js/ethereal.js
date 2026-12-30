/*
 * ethereal.js — makes a photo look misty, faded and glowing, like a memory.
 *
 * Every effect is a dial. Set one to 0 to switch it off.
 * Used by Fog.mount({ paint: ... }) so the sharp photo and the foggy copy
 * always get exactly the same treatment.
 */
(function () {
  'use strict';

  var DEFAULTS = {
    // 1. faded colour: less saturated, softer contrast, lifted shadows
    saturate: 0.55,        // 1 = original colour, 0 = black & white
    contrast: 0.82,        // 1 = original
    brightness: 1.1,       // 1 = original
    lift: 0.08,            // milky shadows: how much white goes into the darkest areas (0–0.3)

    // 2. colour wash over everything (cools the warm wood floor toward lilac-blue)
    tint: [196, 204, 232],
    tintAmount: 0.6,       // 0–1
    tintBlend: 'soft-light',

    // 3. bloom: the bright parts glow and bleed softly into their surroundings
    bloom: 0.4,            // 0–1
    bloomRadius: 0.02,     // as a fraction of the photo width

    // 4. a soft light falling on one spot (x, y as 0–1 of the frame)
    glowAt: [0.78, 0.42],
    glowSize: 0.5,         // as a fraction of the larger side
    glowColor: [255, 244, 238],
    glow: 0.35,            // 0–1

    // 5. the edges dissolve into the white page
    vignette: 0.55,        // 0–1
    vignetteStart: 0.4,    // where the fade begins, from the centre (0–1)

    // 6. fine film grain
    grain: 0.08            // 0–1
  };

  // one reusable scratch canvas, so a video doesn't allocate a new one every frame
  var scratchCanvas = null;
  function scratch(w, h) {
    if (!scratchCanvas) scratchCanvas = Fog.makeCanvas(w, h);
    if (scratchCanvas.width !== w || scratchCanvas.height !== h) { scratchCanvas.width = w; scratchCanvas.height = h; }
    return scratchCanvas;
  }

  var grainTile = null;
  function grainPattern(ctx) {
    if (!grainTile) {
      grainTile = Fog.makeCanvas(160, 160);
      var g = grainTile.getContext('2d');
      var data = g.createImageData(160, 160);
      for (var i = 0; i < data.data.length; i += 4) {
        var v = Math.random() * 255;
        data.data[i] = data.data[i + 1] = data.data[i + 2] = v;
        data.data[i + 3] = 255;
      }
      g.putImageData(data, 0, 0);
    }
    return ctx.createPattern(grainTile, 'repeat');
  }

  function rgba(c, a) { return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }

  function paint(ctx, img, w, h, info, settings) {
    var o = {};
    for (var k in DEFAULTS) o[k] = DEFAULTS[k];
    for (k in settings) o[k] = settings[k];
    var focus = (info && info.focus) || [0.5, 0.5];

    // 1. faded colour
    // Done with blending rather than canvas filters, so every browser (Safari has no
    // canvas filters) gets exactly the same colours.
    Fog.drawCover(ctx, img, w, h, 0, focus);
    {
      if (o.brightness > 1) {            // brighter: add a share of the image to itself
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = Math.min(1, o.brightness - 1);
        ctx.drawImage(ctx.canvas, 0, 0);
      } else if (o.brightness < 1) {     // darker: a veil of black
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1 - o.brightness;
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, w, h);
      }
      if (o.saturate < 1) {              // 'saturation' with grey takes the colour out; the alpha says how much
        ctx.globalCompositeOperation = 'saturation';
        ctx.globalAlpha = 1 - o.saturate;
        ctx.fillStyle = '#808080';
        ctx.fillRect(0, 0, w, h);
      }
      if (o.contrast < 1) {              // contrast below 1 is the same as mixing in mid grey
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1 - o.contrast;
        ctx.fillStyle = '#808080';
        ctx.fillRect(0, 0, w, h);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    if (o.lift > 0) {
      // 'screen' with a dark grey raises the shadows smoothly and leaves the highlights alone
      ctx.globalCompositeOperation = 'screen';
      var l = Math.round(o.lift * 255);
      ctx.fillStyle = 'rgb(' + l + ',' + l + ',' + l + ')';
      ctx.fillRect(0, 0, w, h);
    }

    // 2. colour wash
    if (o.tintAmount > 0) {
      ctx.globalCompositeOperation = o.tintBlend;
      ctx.fillStyle = rgba(o.tint, o.tintAmount);
      ctx.fillRect(0, 0, w, h);
    }
    ctx.globalCompositeOperation = 'source-over';

    // 3. bloom
    if (o.bloom > 0) {
      // worked out at quarter size: it's a blur anyway, and this keeps video smooth
      var bw = Math.max(1, Math.round(w / 4)), bh = Math.max(1, Math.round(h / 4));
      var copy = scratch(bw, bh), cctx = copy.getContext('2d');
      cctx.clearRect(0, 0, bw, bh);
      Fog.drawBlurred(cctx, ctx.canvas, bw, bh, Math.max(1, o.bloomRadius * bw));
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = o.bloom;
      ctx.drawImage(copy, 0, 0, w, h);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }

    // 4. soft light
    if (o.glow > 0) {
      var gx = o.glowAt[0] * w, gy = o.glowAt[1] * h, gr = o.glowSize * Math.max(w, h);
      var light = ctx.createRadialGradient(gx, gy, 0, gx, gy, gr);
      light.addColorStop(0, rgba(o.glowColor, o.glow));
      light.addColorStop(1, rgba(o.glowColor, 0));
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = light;
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
    }

    // 5. white vignette (an ellipse matching the frame)
    if (o.vignette > 0) {
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.scale(w / 2, h / 2);
      var v = ctx.createRadialGradient(0, 0, o.vignetteStart, 0, 0, 1.15);
      v.addColorStop(0, 'rgba(255,255,255,0)');
      v.addColorStop(1, 'rgba(255,255,255,' + o.vignette + ')');
      ctx.fillStyle = v;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
    }

    // 6. grain
    if (o.grain > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'overlay';
      ctx.globalAlpha = o.grain;
      // on video the grain dances from frame to frame, like real film
      var jx = info && info.live ? Math.random() * 160 : 0, jy = info && info.live ? Math.random() * 160 : 0;
      ctx.translate(-jx, -jy);
      ctx.fillStyle = grainPattern(ctx);
      ctx.fillRect(0, 0, w + jx, h + jy);
      ctx.restore();
    }
  }

  window.Ethereal = {
    defaults: DEFAULTS,
    // returns a painter for Fog.mount({ paint: Ethereal.painter({...}) })
    painter: function (settings) {
      return function (ctx, img, w, h, info) { paint(ctx, img, w, h, info, settings); };
    }
  };
})();
