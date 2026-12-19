'use strict';
(function () {
  var DATA = null;
  var form = document.getElementById('checkerForm');

  function money(n) { return '$' + Math.round(n).toLocaleString('en-US'); }
  function signed(n) { return (n < 0 ? '-$' : '+$') + Math.abs(Math.round(n)).toLocaleString('en-US'); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function readInput() {
    var fd = new FormData(form);
    return {
      tier: fd.get('tier'), transmission: fd.get('transmission'), year: fd.get('year'),
      miles: Math.max(0, Number(fd.get('miles')) || 0), model: fd.get('model'), cab: fd.get('cab'),
      trim: fd.get('trim'), drive: fd.get('drive'), title: fd.get('title'),
      documentation: fd.get('documentation'), deleteStatus: fd.get('deleteStatus'),
      lift: fd.get('lift'), bed: fd.get('bed'), rust: fd.get('rust'),
      interior: fd.get('interior'), freshPowertrain: fd.get('freshPowertrain')
    };
  }

  function render() {
    if (!DATA) return;
    var r = window.RamCalc.calculate(readInput(), DATA);
    document.getElementById('verdictPrice').textContent = money(r.low) + ' - ' + money(r.high);
    document.getElementById('verdictMeta').innerHTML =
      'Point estimate <strong>' + money(r.point) + '</strong> &middot; Tier ' + r.tierUsed +
      ' &middot; ' + esc(r.bandLabel) + ' mi band &middot; Confidence: <strong>' + esc(r.confidence) + '</strong><br>' +
      'Specialty-dealer ask equivalent: <strong>' + money(r.dealerAsk) + '</strong> (x' + r.dealerMultiplier.toFixed(2) + ')<br>' +
      'Time on market: ' + esc(r.timeOnMarket);
    document.getElementById('verdictNotes').innerHTML =
      r.notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('');
    document.getElementById('breakdownBody').innerHTML = r.lines.map(function (l, i) {
      return '<tr><td>' + esc(l.label) + '</td><td class="num">' +
        (i === 0 ? money(l.amount) : signed(l.amount)) + '</td></tr>';
    }).join('') + '<tr><td><strong>Point estimate</strong></td><td class="num"><strong>' + money(r.point) + '</strong></td></tr>';
    document.getElementById('estimateBarText').textContent =
      'Realistic sale · Tier ' + r.tierUsed + ' · ' + money(r.low) + '-' + money(r.high);
  }

  function matrixTable(trans) {
    var head = '<tr><th>Tier</th>' + DATA.mileageBands.map(function (b) {
      return '<th class="num">' + esc(b.label) + '</th>';
    }).join('') + '</tr>';
    var rows = DATA.tiers.map(function (t) {
      var cells = DATA.matrix[trans][String(t.id)].map(function (c) {
        return '<td class="num">' + (c ? (c[0] / 1000) + '-' + (c[1] / 1000) : '—') + '</td>';
      }).join('');
      return '<tr><td><strong>' + t.id + '</strong> ' + esc(t.name) + '</td>' + cells + '</tr>';
    }).join('');
    return '<table><thead>' + head + '</thead><tbody>' + rows + '</tbody></table>';
  }

  function renderStatic() {
    document.getElementById('tierList').innerHTML = DATA.tiers.map(function (t) {
      return '<div class="tier-row"><strong>Tier ' + t.id + ' — ' + esc(t.name) + '</strong><span>' +
        esc(t.description) + '</span></div>';
    }).join('');
    document.getElementById('matrixAuto').innerHTML = matrixTable('68rfe');
    document.getElementById('matrixManual').innerHTML = matrixTable('g56');
    document.getElementById('compNote').textContent =
      DATA.comps.length + ' comparable listings from the ' + DATA.meta.baselineDate +
      ' research snapshot. Asking prices are labeled as asking — they are not sale prices.';
    document.getElementById('compBody').innerHTML = DATA.comps.map(function (c) {
      return '<tr><td>' + esc(c.type) + '</td><td>' + esc(c.date) + '</td><td>' +
        (c.url ? '<a href="' + esc(c.url) + '" target="_blank" rel="noopener noreferrer">' + esc(c.truck) + '</a>' : esc(c.truck)) +
        '</td><td class="num">' + Number(c.miles).toLocaleString('en-US') + '</td><td class="num">' +
        money(c.price) + '</td><td>' + esc(c.location) + '</td></tr>';
    }).join('');

    var p = DATA.pulse || {};
    var drift = Number(p.driftPct) || 0;
    document.getElementById('pulseLine').textContent =
      'Market data updated ' + (p.lastUpdated || DATA.meta.lastUpdated) +
      (drift ? ' · asking-price drift ' + (drift > 0 ? '+' : '') + (drift * 100).toFixed(1) + '% vs baseline' : ' · baseline snapshot');
    var years = Object.keys(p.askingByYear || {}).sort();
    document.getElementById('pulseDetail').innerHTML =
      'Average asking price by model year (Ram 2500, all trims/engines, CarGurus): ' +
      years.filter(function (y) { return p.askingByYear[y]; }).map(function (y) {
        return y + ' <strong>' + money(p.askingByYear[y]) + '</strong>';
      }).join(' · ') + '. ' + esc(p.driftNote || '') +
      ((p.auctionResults && p.auctionResults.length)
        ? '<br>Recent retail auction results captured: ' + p.auctionResults.length + '.'
        : '');
  }

  form.addEventListener('input', render);
  form.addEventListener('change', render);
  document.getElementById('estimateBar').addEventListener('click', function () {
    document.getElementById('verdict').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // Install prompt (Android/Chrome); iOS uses Share -> Add to Home Screen.
  var deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredPrompt = e;
    document.getElementById('installBtn').hidden = false;
  });
  document.getElementById('installBtn').addEventListener('click', function () {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    deferredPrompt.userChoice.then(function () { deferredPrompt = null; });
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { /* offline support is best-effort */ });
    });
  }

  fetch('data.json', { cache: 'no-cache' })
    .then(function (r) { if (!r.ok) throw new Error('data.json ' + r.status); return r.json(); })
    .then(function (d) { DATA = d; renderStatic(); render(); })
    .catch(function () {
      document.getElementById('pulseLine').textContent =
        'Could not load market data. Check your connection and reload.';
    });
})();
