'use strict';
/* Run: node tests/calc.test.js */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { calculate } = require('../calc.js');

const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data.json'), 'utf8'));

const base = {
  tier: 3, transmission: '68rfe', year: 2016, miles: 145000, model: '2500',
  cab: 'crew', trim: 'bighorn', drive: '4x4', title: 'clean',
  documentation: 'na', deleteStatus: 'intact', lift: 'stock', bed: 'stock',
  rust: 'normal', interior: 'good', freshPowertrain: 'none'
};

// 1) 68RFE Tier 3 default: matrix midpoint $32,500 + $1,000 year (2016 vs 2015.5)
//    = $33,500 point; ±7% = ±$2,345 -> $31,200-$35,800 (rounded to $100).
let r = calculate(base, data);
console.log('68RFE Tier 3 default:', r);
assert.strictEqual(r.point, 33500);
assert.strictEqual(r.low, 31200);
assert.strictEqual(r.high, 35800);
assert.strictEqual(r.confidence, 'High');

// 2) G56 Tier 1 documented built, 2017, 80k mi, Laramie Crew 4x4:
//    base midpoint $61,000 + $3,000 year + $5,000 Laramie = $69,000; ±12%.
r = calculate({ ...base, tier: 1, transmission: 'g56', year: 2017, miles: 80000,
  trim: 'laramie', documentation: 'documented', deleteStatus: 'documented',
  lift: 'quality', interior: 'mint', rust: 'rustFree' }, data);
console.log('G56 Tier 1 documented:', r);
assert.strictEqual(r.tierUsed, 1);
assert.strictEqual(r.point, 61000 + 3000 + 5000 + 1000 + 2000 + 1500 + 2000);
assert.strictEqual(r.confidence, 'Low');

// 3) Guardrail case: Tier 1 claimed built, no receipts, rebuilt title,
//    250,000 mi, G56 -> capped Tier 2, then 250k+ undocumented -> Tier 3,
//    then rebuilt title caps Tier 4 and multiplies x0.65.
//    Tier 4 G56 250k+ midpoint $16,500 + $1,000 year (2016) = $17,500;
//    x0.65 = $11,375 -> point $11,400 (rounded), ±12%.
r = calculate({ ...base, tier: 1, transmission: 'g56', miles: 250000,
  documentation: 'undocumented', title: 'rebuilt' }, data);
console.log('Rebuilt-title undocumented-build guardrail:', r);
assert.strictEqual(r.tierUsed, 4);
assert.strictEqual(r.point, 11400);
assert.ok(r.notes.length >= 2, 'guardrail notes present');

// 4) Tier 5 under 150k uses the 150-200k band with a note.
r = calculate({ ...base, tier: 5, miles: 90000 }, data);
assert.strictEqual(r.bandLabel, '150-200k');
assert.ok(r.notes.some(n => n.includes('150-200k')));

// 5) Aisin uses the 68RFE matrix + $2,000.
const auto = calculate(base, data);
const aisin = calculate({ ...base, transmission: 'aisin', model: '3500dually' }, data);
assert.strictEqual(aisin.point - auto.point, 2000 + 2000); // Aisin + dually

console.log('All calc tests passed.');
