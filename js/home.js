(function () {
  'use strict';
  var print = document.querySelector('.print');
  var glass = print && print.querySelector('.print__glass');
  if (!glass || !window.Fog) return;

  Fog.mount(glass, {
    src: glass.querySelector('.print__photo').getAttribute('src'),
    texture: null,            // e.g. 'assets/img/plastic-scan.jpg' once you have real scans
    milk: [246, 246, 244],    // whiter film, to sit quietly on the white page
    brush: 80,
    onReady: function () {
      // let the browser paint the sharp photo first, then it steams up
      requestAnimationFrame(function () { glass.classList.add('is-fogged'); });
    },
    onFirstWipe: function () { print.classList.add('is-wiped'); }
  });
})();
