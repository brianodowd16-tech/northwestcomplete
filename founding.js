/* Founding-client offer banner. Fills every [data-founding] element while the
   offer is open (api/founding.php). Stays empty, so takes no space, otherwise.
   Use data-founding="checkout" on the booking page. */
(function () {
  var slots = document.querySelectorAll('[data-founding]');
  if (!slots.length || !window.fetch) return;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }

  fetch('api/founding.php', { headers: { Accept: 'application/json' } })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (d) {
      if (!d || !d.open || !(d.left > 0)) return;
      var date = new Date(d.deadline + 'T12:00:00Z');
      if (isNaN(date)) return;
      date = date.toLocaleDateString('en-IE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

      slots.forEach(function (slot) {
        var wrap = el('div', 'wrap');
        var box = el('aside', 'founding');
        box.setAttribute('aria-label', 'Founding-client offer');
        var body = el('div', 'founding__body');
        body.appendChild(el('p', 'founding__tag', 'Founding-client offer'));
        body.appendChild(el('p', 'founding__text', d.total + ' founding-client places. Book your €1,000 systems audit by ' + date +
          ': the €1,000 comes off the setup fee of any plan you start within 6 months, and founding prices are yours for life. Book now, audit from January to March.'));
        var meta = el('p', 'founding__meta');
        meta.appendChild(el('strong', '', d.left + ' of ' + d.total + (d.left === 1 ? ' place' : ' places') + ' left'));
        meta.appendChild(el('span', '', 'Closes ' + date));
        body.appendChild(meta);
        box.appendChild(body);

        if (slot.getAttribute('data-founding') === 'checkout') {
          box.appendChild(el('p', 'founding__note', 'The credit applies automatically when you book here.'));
        } else {
          var a = el('a', 'btn btn--sm founding__cta', 'Book your audit ');
          a.href = 'book-audit.html';
          var arrow = el('span', '', '→');
          arrow.setAttribute('aria-hidden', 'true');
          a.appendChild(arrow);
          box.appendChild(a);
        }
        wrap.appendChild(box);
        slot.appendChild(wrap);
      });
    })
    .catch(function () {});
})();
