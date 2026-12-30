/*
 * clock.js — a live date and time, in the visitor's own time zone.
 *   <span data-clock="date"></span>  →  December 29, 2026
 *   <span data-clock="time"></span>  →  17:42:08
 */
(function () {
  'use strict';
  var els = document.querySelectorAll('[data-clock]');
  if (!els.length) return;

  var dateFormat = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  function tick() {
    var now = new Date();
    var date = dateFormat.format(now);
    var time = pad(now.getHours()) + ':' + pad(now.getMinutes()) + ':' + pad(now.getSeconds());
    for (var i = 0; i < els.length; i++) {
      var text = els[i].getAttribute('data-clock') === 'date' ? date : time;
      if (els[i].textContent !== text) els[i].textContent = text;
    }
    // next update right as the next second starts, so it never skips or stutters
    setTimeout(tick, 1000 - now.getMilliseconds() + 5);
  }
  tick();
})();
