(function () {
  'use strict';
  var hero = document.querySelector('.hero');
  if (!hero || !window.Fog) return;

  Fog.mount(hero, {
    src: hero.querySelector('.hero__photo').getAttribute('src'),
    texture: null,            // e.g. 'assets/img/plastic-scan.jpg' once you have real scans
    milk: [246, 246, 244],    // a white film, to match the white site
    onReady: function () {
      // let the browser paint the sharp photo first, then it steams up
      requestAnimationFrame(function () { hero.classList.add('is-fogged'); });
    }
  });
})();
