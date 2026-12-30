(function () {
  'use strict';
  var hero = document.querySelector('.hero');
  if (!hero || !window.Fog) return;

  // Background slideshow: the list is in index.html (window.HOME_BACKGROUNDS).
  var BACKGROUNDS = window.HOME_BACKGROUNDS || [];
  var SWITCH_EVERY = 15000;   // ms each one stays (12 s)

  // The plastic film over the photo: creases + a glossy sheen
  if (window.Plastic) Plastic.mount(hero, {
    creases: 0.8,            // 0 = no folds, 1 = strong folds
    count: 22,                // how many creases
    softness: 8,              // higher = softer, more out of focus
    sheen: 1,               // glossy highlight, 0–1
    follow: 0,                // how far the sheen drifts with the cursor (px): 0 = the light stays put
    seed: 1                   // change for a different pattern of folds
  });

  // Desktop finger strokes to try: add ?brush=a, ?brush=b or ?brush=c to the address.
  // (Without it, the settings below are used.)
  var BRUSHES = {
    a: { handStrokes: true,  handSize: 1.05, handSpread: 2.6, fingerEdge: 0.28, fingerStrength: 0.6 },  // short strokes, crisp
    b: { handStrokes: false, handSize: 1.1,  handSpread: 2.3, fingerEdge: 0.28, fingerStrength: 0.6 },  // one long smear, crisp
    c: { handStrokes: true,  handSize: 1.3,  handSpread: 2.0, fingerEdge: 0.5,  fingerStrength: 0.5 }   // short strokes, soft and close
  };
  var brushTry = BRUSHES[(location.search.match(/[?&]brush=(\w)/) || [])[1]];

  function withBrush(options) {
    if (brushTry) for (var k in brushTry) options[k] = brushTry[k];
    return options;
  }

  var fog = Fog.mount(hero, withBrush({
    media: hero.querySelector('.hero__photo'), // the photo or video in index.html
    focus: [0.5, 0.5],        // which point stays in frame when cropped (0–1 across, 0–1 down)
    milk: [246, 246, 244],    // a white film, to match the white site
    milkOpacity: 0.44,        // how thick the fog is (0–1)
    milkOpacityMobile: 0.70,  // thicker on phones, so the photo stays hidden until wiped
    framing: {                // on phones only, per background
      'selfie2.jpg': { lower: 0.1 } // move it down 20% of the screen, so the face isn't under the menu
    },
    rotateToFit: 'left',      // on a portrait phone, landscape photos/videos turn a quarter to fill the screen:
                              // 'left' (counter-clockwise), 'right' (clockwise) or false (no turning)

    fadeTime: 2800,           // ms for one background to melt into the next

    // how quickly the fog comes back
    returnDelay: 350,         // ms of stillness before it starts
    returnTime: 1600,         // ms to fully return

    // the wipe: 'fingers' = a hand smearing a cold window, 'round' = a soft circle
    brushShape: 'fingers',
    brush: 56,                // size in px: with fingers, half the hand's width; round: the circle's radius
    fingers: 4,               // how many fingers (on phones it's the one real finger)
    palm: 0,                  // how much the palm thins the fog between fingers (0–1): 0 keeps the fingers apart
    fingerStrength: 0.6,      // desktop hand: how clear each finger track is (0–1)
    handSize: 1.05,           // desktop hand: how wide each finger is
    handSpread: 2.6,          // desktop hand: how far apart the fingers are (lower = closer)
    fingerEdge: 0.28,         // edge of a track: 0.2 = crisp like a real wipe, 0.6 = soft
    drips: 0,                 // water running down from the tracks: 0 = none, 1 = a few, 2 = lots
    oneFinger: false,         // true: desktop wipes with one finger too, like on phones (false = the whole hand)
    touchSize: 1.6,           // one-finger wipe: how wide (1 = one finger of the hand)
    touchStrength: 0.8,       // one-finger wipe: how much fog one swipe clears (0–1)

    handStrokes: true,        // desktop hand: wipes in short strokes (press, smear, lift); false = one long smear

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
      startSlideshow();
    }
  }));

  function startSlideshow() {
    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (BACKGROUNDS.length < 2 || reduced) return; // reduced motion: keep the first one

    // random order: shuffle the whole list, play it through, reshuffle.
    // The one showing now is never next, so nothing repeats back to back.
    var current = hero.querySelector('.hero__photo').getAttribute('src');
    var deck = [];
    function shuffled() {
      var a = BACKGROUNDS.slice();
      for (var k = a.length - 1; k > 0; k--) { var j = Math.floor(Math.random() * (k + 1)); var tmp = a[k]; a[k] = a[j]; a[j] = tmp; }
      return a;
    }
    function draw() {
      if (!deck.length) deck = shuffled();
      if (deck[0] === current) deck.push(deck.shift()); // don't repeat the one on screen
      return deck[0];
    }

    function next() {
      // wait while the tab is hidden: nobody's looking
      if (document.hidden) {
        document.addEventListener('visibilitychange', function again() {
          document.removeEventListener('visibilitychange', again);
          next();
        });
        return;
      }
      current = deck.shift();
      fog.setMedia(current).then(function (ok) {
        if (ok) return schedule();
        // couldn't load (missing or broken file): drop it and move straight on
        BACKGROUNDS.splice(BACKGROUNDS.indexOf(current), 1);
        deck = deck.filter(function (s) { return s !== current; });
        if (BACKGROUNDS.length > 1) next();
      });
    }
    function schedule() {
      setTimeout(next, SWITCH_EVERY);
      // warm up the next photo in the background so it's ready on time (videos load when needed)
      var upcoming = draw();
      if (!/\.(mp4|mov|m4v|webm)$/i.test(upcoming)) { var warm = new Image(); warm.src = upcoming; }
    }
    schedule();
  }
})();
