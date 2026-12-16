/* Pricing page: refreshes the tier cards from tiers.json, the single source of
   tier names, prices and contents. The cards in pricing.html hold the same
   figures as static HTML, so the page works without JavaScript. */
(function () {
  var grid = document.getElementById('tiers');
  if (!grid || !window.fetch) return;
  var eur = function (n) { return '€' + Math.round(n).toLocaleString('en-IE'); };
  fetch('tiers.json', { headers: { Accept: 'application/json' } })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (d) {
      if (!d || !Array.isArray(d.tiers)) return;
      var months = d.term_months || 12;
      var off = typeof d.pay_in_full_discount === 'number' ? d.pay_in_full_discount : 0.1;
      d.tiers.forEach(function (t) {
        var card = grid.querySelector('[data-tier="' + t.id + '"]');
        if (!card) return;
        var vals = {
          name: t.name,
          monthly: eur(t.monthly),
          setup: eur(t.setup),
          year1: eur(t.setup + months * t.monthly),
          year1full: eur(t.setup + months * t.monthly * (1 - off)),
          gets: t.gets
        };
        Object.keys(vals).forEach(function (k) {
          var el = card.querySelector('[data-f="' + k + '"]');
          if (el && el.textContent !== vals[k]) el.textContent = vals[k];
        });
      });
    })
    .catch(function () {});
})();
