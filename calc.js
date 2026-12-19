/* Ram Cummins tiered valuation — implements report section 7 formula.
   Shared by the browser app and the Node test suite. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RamCalc = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function mileageBandIndex(miles) {
    if (miles < 100000) return 0;
    if (miles < 150000) return 1;
    if (miles < 200000) return 2;
    if (miles < 250000) return 3;
    return 4;
  }

  function round100(n) { return Math.round(n / 100) * 100; }

  function confidence(tier, trans, miles) {
    if (tier === 1) return 'Low';
    if (miles >= 250000 && tier <= 2) return 'Low';
    if (tier === 5) return 'Medium';
    if (trans !== 'g56' && tier >= 3 && miles >= 100000 && miles < 250000) return 'High';
    if (trans !== 'g56' && tier === 2) return 'Medium-high';
    if (trans === 'g56' && tier >= 3 && miles >= 100000 && miles < 200000) return 'Medium';
    return 'Medium';
  }

  function timeOnMarket(tier, trans, input) {
    if (tier === 1 || input.title === 'rebuilt' || input.bed !== 'stock')
      return '60-180 days is normal at specialty/built/flatbed/rebuilt pricing; budget a 5-10% cut at day 45-60.';
    if (tier === 2 || trans === 'g56')
      return 'About 4-10 weeks at a private-party-realistic price.';
    if (tier === 5)
      return 'About 2-8 weeks if priced as a work truck; condition variance is huge.';
    return 'About 2-6 weeks when priced correctly.';
  }

  /**
   * input: {tier, year, miles, model, transmission, cab, trim, drive, title,
   *         documentation, deleteStatus, lift, bed, rust, interior, freshPowertrain}
   * data: parsed data.json
   */
  function calculate(input, data) {
    var adj = data.adjustments;
    var notes = [];
    var lines = [];
    var tier = Number(input.tier);
    var miles = Number(input.miles);
    var trans = input.transmission; // g56 | 68rfe | aisin
    var matrixTrans = trans === 'g56' ? 'g56' : '68rfe';

    // Guardrails (report section 7)
    if (tier === 1 && input.documentation !== 'documented') {
      tier = 2;
      notes.push('Guardrail: Tier 1 requires a documented build. Undocumented "built" claims cap at Tier 2 and earn $0 build credit.');
    }
    var freshDocumented = ['documentedMotor', 'documentedBuiltTrans', 'documentedClutch', 'documentedBoth']
      .indexOf(input.freshPowertrain) !== -1;
    if (miles > 250000 && tier <= 2 && !freshDocumented) {
      tier = 3;
      notes.push('Guardrail: 250k+ miles in Tier 1-2 requires a documented fresh motor/trans; priced as Tier 3.');
    }
    if (input.rust === 'rot' && tier < 5) {
      tier += 1;
      notes.push('Guardrail: rocker/cab-corner/bedside rot drops the truck a tier (frame rot = work/parts value only).');
    }
    if (input.title === 'rebuilt' && tier < 4) {
      tier = 4;
      notes.push('Guardrail: rebuilt/salvage title caps the tier at 4 regardless of cosmetics.');
    }

    var band = mileageBandIndex(miles);
    var cell = data.matrix[matrixTrans][String(tier)][band];
    if (!cell) {
      cell = data.matrix[matrixTrans][String(tier)][2];
      notes.push('Tier 5 has no under-150k cell; priced from the 150-200k band.');
      band = 2;
    }
    var base = (cell[0] + cell[1]) / 2;
    lines.push({ label: 'Tier ' + tier + ' ' + (trans === 'g56' ? 'G56' : trans === 'aisin' ? 'Aisin (68RFE matrix)' : '68RFE') +
      ' base, ' + data.mileageBands[band].label + ' mi (matrix $' + cell[0].toLocaleString('en-US') +
      '-$' + cell[1].toLocaleString('en-US') + ')', amount: base });
    var total = base;

    function add(label, amount) {
      if (!amount) return;
      lines.push({ label: label, amount: amount });
      total += amount;
    }

    add('Model year ' + input.year + ' vs 2015.5 midpoint', adj.yearPerYearFrom2015_5 * (Number(input.year) - 2015.5));

    var trimAdj = adj.trim[input.trim] || 0;
    if (miles > adj.trimHalveAboveMiles) trimAdj = trimAdj / 2;
    add('Trim adjustment' + (miles > adj.trimHalveAboveMiles ? ' (halved over 200k mi)' : ''), trimAdj);

    if (input.cab === 'mega') add('Mega Cab', adj.cab.mega);
    if (input.cab === 'regular') add('Regular Cab', trans === 'g56' ? adj.cab.regularG56 : adj.cab.regularAuto);

    if (input.model === '3500srw') add('3500 SRW vs 2500', adj.model['3500srw']);
    if (input.model === '3500dually') add('3500 dually', tier === 5 ? adj.model['3500duallyWorkGrade'] : adj.model['3500dually']);

    if (input.drive === '2wd') add('2WD', adj.twoWheelDrive);
    if (trans === 'aisin') add('Aisin AS69RC vs 68RFE', adj.aisin);

    add('Delete/tune status', adj.deleteStatus[input.deleteStatus] || 0);
    add('Lift/wheels/tires', adj.lift[input.lift] || 0);
    add('Bed', adj.bed[input.bed] || 0);
    add('Rust / region', adj.rust[input.rust] || 0);
    add('Interior', adj.interior[input.interior] || 0);
    if (input.freshPowertrain === 'undocumented') {
      notes.push('Undocumented fresh motor/trans claim: $0 credit. Paperwork is what gets paid for.');
    } else {
      add('Documented fresh powertrain', adj.freshPowertrain[input.freshPowertrain] || 0);
    }

    // Daily drift from the market pulse (separate labeled line)
    var driftPct = (data.pulse && Number(data.pulse.driftPct)) || 0;
    if (driftPct) {
      var driftAmt = total * driftPct;
      lines.push({ label: 'Asking-price drift since ' + data.meta.baselineDate + ' baseline (' +
        (driftPct > 0 ? '+' : '') + (driftPct * 100).toFixed(1) + '%)', amount: driftAmt });
      total += driftAmt;
    }

    if (input.title === 'rebuilt') {
      var before = total;
      total = total * adj.rebuiltTitleMultiplier;
      lines.push({ label: 'Rebuilt/salvage title x' + adj.rebuiltTitleMultiplier, amount: total - before });
    }

    var wide = tier === 1 || trans === 'g56' || miles >= 250000;
    var spread = Math.max(total * (wide ? adj.rangePctWide : adj.rangePct), adj.rangeMinDollars);
    var low = round100(Math.max(total - spread, 1000));
    var high = round100(total + spread);
    var point = round100(total);

    var dealerMult = trans === 'g56'
      ? (tier === 2 || tier === 3 ? adj.dealerAskMultiplier.g56Tier2or3 : adj.dealerAskMultiplier.g56Other)
      : adj.dealerAskMultiplier.auto;

    return {
      tierUsed: tier,
      bandLabel: data.mileageBands[band].label,
      point: point,
      low: low,
      high: high,
      dealerAsk: round100(total * dealerMult),
      dealerMultiplier: dealerMult,
      confidence: confidence(tier, trans, miles),
      timeOnMarket: timeOnMarket(tier, trans, input),
      lines: lines,
      notes: notes
    };
  }

  return { calculate: calculate, mileageBandIndex: mileageBandIndex };
});
