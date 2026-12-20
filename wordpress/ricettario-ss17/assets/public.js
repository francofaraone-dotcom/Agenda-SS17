/* Portale clienti: nasconde i piatti che contengono gli allergeni selezionati. */
(function () {
  document.querySelectorAll('.rss17-portal').forEach(function (portal) {
    var boxes = portal.querySelectorAll('.rss17-filter input');
    function apply() {
      var sel = Array.prototype.filter.call(boxes, function (b) { return b.checked; }).map(function (b) { return b.value; });
      var visible = 0;
      portal.querySelectorAll('.rss17-dish').forEach(function (d) {
        var tags = (d.getAttribute('data-tags') || '').split(' ');
        var ok = sel.every(function (s) { return s.charAt(0) === '@' ? tags.indexOf(s) >= 0 : tags.indexOf(s) < 0; });
        d.hidden = !ok;
        if (ok) visible++;
      });
      portal.querySelectorAll('.rss17-course').forEach(function (h) {
        var n = h.nextElementSibling, any = false;
        while (n && n.classList.contains('rss17-dish')) { if (!n.hidden) any = true; n = n.nextElementSibling; }
        h.hidden = !any;
      });
      var empty = portal.querySelector('.rss17-empty');
      if (empty) empty.hidden = visible > 0;
    }
    boxes.forEach(function (b) { b.addEventListener('change', apply); });
  });
})();
