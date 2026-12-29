(function () {
  'use strict';
  var hero = document.querySelector('.hero');
  if (!hero || !window.Fog) return;

  Fog.mount(hero, {
    src: hero.querySelector('.hero__photo').getAttribute('src'),
    focus: [0.8, 0.45],       // keep the face in frame on narrow screens
    milk: [246, 246, 244],    // a white film, to match the white site

    // The "mystical" look. Every dial is explained in js/ethereal.js;
    // anything left out uses the default there. Set a dial to 0 to switch it off.
    paint: window.Ethereal && Ethereal.painter({
      saturate: 0.55,
      contrast: 0.82,
      brightness: 1.1,
      lift: 0.08,
      tint: [196, 204, 232],  // lilac-blue
      tintAmount: 0.6,
      bloom: 0.4,
      glowAt: [0.8, 0.42],    // a soft light on the face
      glow: 0.25,
      vignette: 0.55,
      grain: 0.08
    }),

    onReady: function () {
      // let the browser paint the sharp photo first, then it steams up
      requestAnimationFrame(function () { hero.classList.add('is-fogged'); });
    }
  });
})();
