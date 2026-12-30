(function () {
  'use strict';
  var hero = document.querySelector('.hero');
  if (!hero || !window.Fog) return;

  // The plastic film over the photo: creases + a glossy sheen
  if (window.Plastic) Plastic.mount(hero, {
    creases: 0.8,            // 0 = no folds, 1 = strong folds
    count: 22,                // how many creases
    softness: 8,              // higher = softer, more out of focus
    sheen: 1,               // glossy highlight, 0–1
    follow: 28,               // how far the sheen drifts with the cursor (px)
    seed: 1                   // change for a different pattern of folds
  });

  Fog.mount(hero, {
    media: hero.querySelector('.hero__photo'), // the photo or video in index.html
    focus: [0.5, 0.5],        // which point stays in frame when cropped (0–1 across, 0–1 down)
    milk: [246, 246, 244],    // a white film, to match the white site

    // how quickly the fog comes back
    returnDelay: 350,         // ms of stillness before it starts
    returnTime: 1600,         // ms to fully return

    // the wipe: 'fingers' = a hand smearing a cold window, 'round' = a soft circle
    brushShape: 'fingers',
    brush: 50,                // size in px: with fingers, half the hand's width; round: the circle's radius
    fingers: 5,               // how many fingers (on phones it's the one real finger)
    palm: 0.14,               // how much the palm thins the fog between fingers (0–1)

    // mystical look
    paint: window.Ethereal && Ethereal.painter({
      saturate: 0.55,
      contrast: 0.82,
      brightness: 1.0,
      lift: 0.05,
      tint: [196, 204, 232],  // lilac-blue
      tintAmount: 0.6,
      bloom: 0.3,
      glowAt: [0.8, 0.42],    // a soft light falling here
      glow: 0.20,
      vignette: 0.55,
      grain: 0.08
    }),

    onReady: function () {
      // let the browser paint the sharp image first, then it steams up
      requestAnimationFrame(function () { hero.classList.add('is-fogged'); });
    }
  });
})();
