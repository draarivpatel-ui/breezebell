import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDecisionSummary,
  explainSlotDose
} from '../src/engine/scheduler.js';
import {
  filtrationSensitivityCurve
} from '../src/engine/exposure.js';

// ---------------------------------------------------------------------------
// buildDecisionSummary
// ---------------------------------------------------------------------------

test('decision summary returns all required fields', () => {
  const summary = buildDecisionSummary({ scenarioId: 'wildfire', minutes: 420 });
  assert.equal(typeof summary.actionVerb, 'string');
  assert.equal(typeof summary.tone, 'string');
  assert.equal(typeof summary.urgency, 'string');
  assert.equal(typeof summary.reason, 'string');
  assert.ok(summary.reason.length > 0);
  assert.equal(typeof summary.aqi, 'number');
  assert.equal(typeof summary.categoryLabel, 'string');
  assert.equal(typeof summary.dominantPollutantLabel, 'string');
  assert.equal(typeof summary.pm25DoseUg, 'number');
  assert.equal(typeof summary.totalDoseUg, 'number');
  assert.equal(summary.synthetic, true);
});

test('decision summary for wildfire morning triggers action alert', () => {
  const summary = buildDecisionSummary({ scenarioId: 'wildfire', minutes: 420, activity: 'Active Playground' });
  assert.equal(summary.action, 'Indoor + Asthma Action Alert');
  assert.equal(summary.actionVerb, 'ACTION ALERT');
  assert.equal(summary.tone, 'danger');
  assert.equal(summary.urgency, 'high');
});

test('decision summary for clean scenario recommends going outdoors', () => {
  const summary = buildDecisionSummary({ scenarioId: 'clean', minutes: 600, activity: 'Active Playground' });
  assert.equal(summary.action, 'Go Full Outdoor');
  assert.equal(summary.actionVerb, 'GO OUTDOORS');
  assert.equal(summary.tone, 'safe');
  assert.equal(summary.urgency, 'none');
});

test('decision summary for ozone peak with vigorous activity triggers alert', () => {
  const summary = buildDecisionSummary({ scenarioId: 'ozone', minutes: 900, activity: 'Vigorous PE/Sports' });
  assert.equal(summary.action, 'Indoor + Asthma Action Alert');
  assert.equal(summary.actionVerb, 'ACTION ALERT');
});

test('decision summary for moderate air recommends shortening', () => {
  const summary = buildDecisionSummary({ scenarioId: 'ozone', minutes: 480, activity: 'Walking/Light Recess' });
  assert.ok(['Go Full Outdoor', 'Shorten & Reduce Intensity'].includes(summary.action));
});

test('decision summary reason mentions dominant pollutant and AQI', () => {
  const summary = buildDecisionSummary({ scenarioId: 'wildfire', minutes: 420 });
  assert.match(summary.reason, /PM2\.5/);
  assert.match(summary.reason, /AQI \d+/);
});

test('decision summary reason mentions WHO ratio when exceeded', () => {
  const summary = buildDecisionSummary({ scenarioId: 'wildfire', minutes: 420 });
  assert.match(summary.reason, /WHO/);
});

test('decision summary indoor zone shows reduced effective PM2.5', () => {
  const outdoor = buildDecisionSummary({ scenarioId: 'wildfire', minutes: 420, zone: 'outdoor-blacktop' });
  const indoor = buildDecisionSummary({ scenarioId: 'wildfire', minutes: 420, zone: 'hepa-classroom' });
  assert.ok(indoor.effectivePM25 < outdoor.effectivePM25);
  assert.match(indoor.reason, /filtered indoor/i);
});

test('decision summary dose is positive for polluted scenarios', () => {
  const summary = buildDecisionSummary({ scenarioId: 'wildfire', minutes: 420 });
  assert.ok(summary.pm25DoseUg > 0);
  assert.ok(summary.totalDoseUg > 0);
  assert.ok(summary.totalDoseUg >= summary.pm25DoseUg);
});

test('decision summary dose is low for clean scenario', () => {
  const summary = buildDecisionSummary({ scenarioId: 'clean', minutes: 600 });
  assert.ok(summary.pm25DoseUg < 5);
});

test('decision summary is deterministic', () => {
  const first = buildDecisionSummary({ scenarioId: 'dust', minutes: 660 });
  const second = buildDecisionSummary({ scenarioId: 'dust', minutes: 660 });
  assert.deepEqual(first, second);
});

test('decision summary handles all four scenarios', () => {
  for (const id of ['wildfire', 'ozone', 'dust', 'clean']) {
    const summary = buildDecisionSummary({ scenarioId: id, minutes: 600 });
    assert.equal(summary.scenarioId, id);
    assert.ok(Number.isFinite(summary.aqi));
    assert.ok(Number.isFinite(summary.pm25DoseUg));
  }
});

test('decision summary handles all age bands', () => {
  for (const band of ['Ages 5-8', 'Ages 9-12', 'Ages 13-17']) {
    const summary = buildDecisionSummary({ scenarioId: 'wildfire', minutes: 420, ageBand: band });
    assert.equal(summary.ageBand, band);
    assert.ok(summary.pm25DoseUg > 0);
  }
});

test('decision summary handles all activity tiers', () => {
  for (const activity of ['Resting/Reading', 'Walking/Light Recess', 'Active Playground', 'Vigorous PE/Sports']) {
    const summary = buildDecisionSummary({ scenarioId: 'wildfire', minutes: 420, activity });
    assert.equal(summary.activity, activity);
    assert.ok(summary.pm25DoseUg > 0);
  }
});

test('decision summary vigorous activity produces higher dose than resting', () => {
  const resting = buildDecisionSummary({ scenarioId: 'wildfire', minutes: 420, activity: 'Resting/Reading' });
  const vigorous = buildDecisionSummary({ scenarioId: 'wildfire', minutes: 420, activity: 'Vigorous PE/Sports' });
  assert.ok(vigorous.pm25DoseUg > resting.pm25DoseUg);
});

test('decision summary clamps minutes to valid day range', () => {
  const negative = buildDecisionSummary({ scenarioId: 'clean', minutes: -100 });
  assert.equal(negative.minutes, 0);
  const beyond = buildDecisionSummary({ scenarioId: 'clean', minutes: 9999 });
  assert.equal(beyond.minutes, 1440);
});

test('decision summary time label uses day-boundary aware formatting', () => {
  const summary = buildDecisionSummary({ scenarioId: 'clean', minutes: 1440 });
  assert.equal(summary.timeLabel, '24:00');
});

test('decision summary category color is a valid hex color', () => {
  const summary = buildDecisionSummary({ scenarioId: 'wildfire', minutes: 420 });
  assert.match(summary.categoryColor, /^#[0-9a-f]{6}$/i);
  assert.match(summary.categoryBackground, /^#[0-9a-f]{6}$/i);
});

// ---------------------------------------------------------------------------
// filtrationSensitivityCurve
// ---------------------------------------------------------------------------

test('sensitivity curve returns 15 points (3 HVAC x 5 unit counts)', () => {
  const curve = filtrationSensitivityCurve({ outdoorPM25: 98 });
  assert.equal(curve.points.length, 15);
  assert.deepEqual(curve.hvacTiers, ['None', 'MERV-8', 'MERV-13']);
  assert.equal(curve.maxUnits, 4);
});

test('sensitivity curve covers every HVAC tier and unit count combination', () => {
  const curve = filtrationSensitivityCurve({ outdoorPM25: 50 });
  const combos = new Set(curve.points.map((p) => p.hvac + ':' + p.portableUnits));
  assert.equal(combos.size, 15);
  for (const hvac of ['None', 'MERV-8', 'MERV-13']) {
    for (let units = 0; units <= 4; units += 1) {
      assert.ok(combos.has(hvac + ':' + units), 'missing ' + hvac + ':' + units);
    }
  }
});

test('sensitivity curve dose saved increases monotonically with portable units', () => {
  const curve = filtrationSensitivityCurve({ outdoorPM25: 98 });
  for (const hvac of curve.hvacTiers) {
    const points = curve.points.filter((p) => p.hvac === hvac).sort((a, b) => a.portableUnits - b.portableUnits);
    for (let i = 1; i < points.length; i += 1) {
      assert.ok(points[i].doseSavedPercent >= points[i - 1].doseSavedPercent,
        hvac + ' units ' + i + ' should save >= units ' + (i - 1));
    }
  }
});

test('sensitivity curve indoor PM2.5 decreases monotonically with portable units', () => {
  const curve = filtrationSensitivityCurve({ outdoorPM25: 98 });
  for (const hvac of curve.hvacTiers) {
    const points = curve.points.filter((p) => p.hvac === hvac).sort((a, b) => a.portableUnits - b.portableUnits);
    for (let i = 1; i < points.length; i += 1) {
      assert.ok(points[i].indoorPM25 <= points[i - 1].indoorPM25,
        hvac + ' units ' + i + ' should have <= indoor PM2.5 than units ' + (i - 1));
    }
  }
});

test('sensitivity curve MERV-13 saves more than MERV-8 which saves more than None', () => {
  const curve = filtrationSensitivityCurve({ outdoorPM25: 98 });
  for (let units = 0; units <= 4; units += 1) {
    const none = curve.points.find((p) => p.hvac === 'None' && p.portableUnits === units);
    const merv8 = curve.points.find((p) => p.hvac === 'MERV-8' && p.portableUnits === units);
    const merv13 = curve.points.find((p) => p.hvac === 'MERV-13' && p.portableUnits === units);
    assert.ok(merv13.doseSavedPercent >= merv8.doseSavedPercent, 'MERV-13 >= MERV-8 at ' + units + ' units');
    assert.ok(merv8.doseSavedPercent >= none.doseSavedPercent, 'MERV-8 >= None at ' + units + ' units');
  }
});

test('sensitivity curve zero units with no HVAC saves zero percent', () => {
  const curve = filtrationSensitivityCurve({ outdoorPM25: 98 });
  const baseline = curve.points.find((p) => p.hvac === 'None' && p.portableUnits === 0);
  assert.equal(baseline.doseSavedPercent, 0);
});

test('sensitivity curve max dose saved is the maximum across all points', () => {
  const curve = filtrationSensitivityCurve({ outdoorPM25: 98 });
  const actualMax = Math.max(...curve.points.map((p) => p.doseSavedPercent));
  assert.equal(curve.maxDoseSavedPercent, actualMax);
});

test('sensitivity curve CADR increases with portable units', () => {
  const curve = filtrationSensitivityCurve({ outdoorPM25: 50 });
  for (const hvac of curve.hvacTiers) {
    const points = curve.points.filter((p) => p.hvac === hvac).sort((a, b) => a.portableUnits - b.portableUnits);
    for (let i = 1; i < points.length; i += 1) {
      assert.ok(points[i].totalCADRM3H > points[i - 1].totalCADRM3H);
    }
  }
});

test('sensitivity curve is deterministic', () => {
  const first = filtrationSensitivityCurve({ outdoorPM25: 75, ageBand: 'Ages 5-8' });
  const second = filtrationSensitivityCurve({ outdoorPM25: 75, ageBand: 'Ages 5-8' });
  assert.deepEqual(first, second);
});

test('sensitivity curve handles zero outdoor PM2.5', () => {
  const curve = filtrationSensitivityCurve({ outdoorPM25: 0 });
  assert.ok(curve.points.every((p) => p.doseSavedPercent === 0));
  assert.ok(curve.points.every((p) => p.indoorPM25 === 0));
});

test('sensitivity curve all points have finite values', () => {
  const curve = filtrationSensitivityCurve({ outdoorPM25: 200 });
  for (const point of curve.points) {
    assert.ok(Number.isFinite(point.indoorPM25));
    assert.ok(Number.isFinite(point.ioRatio));
    assert.ok(Number.isFinite(point.totalCADRM3H));
    assert.ok(Number.isFinite(point.doseSavedPercent));
    assert.ok(Number.isFinite(point.doseSavedUg));
    assert.ok(Number.isFinite(point.filteredDoseUg));
    assert.ok(Number.isFinite(point.baselineDoseUg));
  }
});

test('sensitivity curve dose saved percent is between 0 and 100', () => {
  const curve = filtrationSensitivityCurve({ outdoorPM25: 150 });
  for (const point of curve.points) {
    assert.ok(point.doseSavedPercent >= 0, 'doseSavedPercent >= 0');
    assert.ok(point.doseSavedPercent <= 100, 'doseSavedPercent <= 100');
  }
});

test('sensitivity curve I/O ratio is between 0 and 1 for indoor points', () => {
  const curve = filtrationSensitivityCurve({ outdoorPM25: 100 });
  for (const point of curve.points) {
    assert.ok(point.ioRatio >= 0 && point.ioRatio <= 1, 'ioRatio in [0,1]: ' + point.ioRatio);
  }
});

test('sensitivity curve respects custom room volume', () => {
  const small = filtrationSensitivityCurve({ outdoorPM25: 98, roomVolumeM3: 100 });
  const large = filtrationSensitivityCurve({ outdoorPM25: 98, roomVolumeM3: 500 });
  const smallBest = Math.max(...small.points.map((p) => p.doseSavedPercent));
  const largeBest = Math.max(...large.points.map((p) => p.doseSavedPercent));
  assert.ok(smallBest > largeBest, 'smaller room benefits more from same CADR');
});

test('sensitivity curve synthetic flag is true', () => {
  const curve = filtrationSensitivityCurve({ outdoorPM25: 50 });
  assert.equal(curve.synthetic, true);
});

// ---------------------------------------------------------------------------
// explainSlotDose
// ---------------------------------------------------------------------------

test('dose explanation returns exactly 4 steps', () => {
  const explanation = explainSlotDose({ scenarioId: 'wildfire', minutes: 420 });
  assert.equal(explanation.steps.length, 4);
});

test('dose explanation steps are numbered 1 through 4', () => {
  const explanation = explainSlotDose({ scenarioId: 'wildfire', minutes: 420 });
  assert.deepEqual(explanation.steps.map((s) => s.step), [1, 2, 3, 4]);
});

test('dose explanation step 1 reports outdoor concentration', () => {
  const explanation = explainSlotDose({ scenarioId: 'wildfire', minutes: 420 });
  const step1 = explanation.steps[0];
  assert.equal(step1.inputs.pm25UgM3, 98);
  assert.equal(step1.result.pm25UgM3, 98);
  assert.match(step1.label, /Outdoor concentration/);
  assert.match(step1.formula, /C_out/);
});

test('dose explanation step 2 for outdoor zone shows no filtration credit', () => {
  const explanation = explainSlotDose({ scenarioId: 'wildfire', minutes: 420, zone: 'outdoor-blacktop' });
  const step2 = explanation.steps[1];
  assert.equal(step2.result.ioRatio, 1);
  assert.match(step2.label, /outdoor/i);
});

test('dose explanation step 2 for indoor zone shows mass balance', () => {
  const explanation = explainSlotDose({ scenarioId: 'wildfire', minutes: 420, zone: 'hepa-classroom' });
  const step2 = explanation.steps[1];
  assert.ok(step2.result.ioRatio < 1);
  assert.ok(step2.result.indoorPM25UgM3 < step2.inputs.outdoorPM25);
  assert.match(step2.formula, /C_ss/);
  assert.match(step2.label, /mass balance/i);
});

test('dose explanation step 3 reports ventilation', () => {
  const explanation = explainSlotDose({ scenarioId: 'wildfire', minutes: 420, ageBand: 'Ages 9-12', activity: 'Active Playground' });
  const step3 = explanation.steps[2];
  assert.equal(step3.inputs.restingVentilationLMin, 7.5);
  assert.equal(step3.inputs.activityMultiplier, 3.2);
  assert.equal(step3.result.minuteVentilationLMin, 24);
  assert.match(step3.formula, /VE = resting/);
});

test('dose explanation step 4 reports dose calculation', () => {
  const explanation = explainSlotDose({ scenarioId: 'wildfire', minutes: 420 });
  const step4 = explanation.steps[3];
  assert.ok(step4.result.pm25DoseUg > 0);
  assert.ok(step4.result.totalDoseUg > 0);
  assert.ok(step4.result.totalDoseUg >= step4.result.pm25DoseUg);
  assert.match(step4.formula, /Dose \(ug\) = C/);
});

test('dose explanation total dose matches step 4 result', () => {
  const explanation = explainSlotDose({ scenarioId: 'wildfire', minutes: 420 });
  const step4 = explanation.steps[3];
  assert.ok(Math.abs(explanation.totalDoseUg - step4.result.totalDoseUg) < 1e-12);
  assert.ok(Math.abs(explanation.pm25DoseUg - step4.result.pm25DoseUg) < 1e-12);
});

test('dose explanation indoor zone reduces dose vs outdoor', () => {
  const outdoor = explainSlotDose({ scenarioId: 'wildfire', minutes: 420, zone: 'outdoor-blacktop' });
  const indoor = explainSlotDose({ scenarioId: 'wildfire', minutes: 420, zone: 'hepa-classroom', hvac: 'MERV-13', portableUnits: 2 });
  assert.ok(indoor.totalDoseUg < outdoor.totalDoseUg);
});

test('dose explanation more portable units reduce indoor dose', () => {
  const zero = explainSlotDose({ scenarioId: 'wildfire', minutes: 420, zone: 'hepa-classroom', portableUnits: 0 });
  const four = explainSlotDose({ scenarioId: 'wildfire', minutes: 420, zone: 'hepa-classroom', portableUnits: 4 });
  assert.ok(four.totalDoseUg < zero.totalDoseUg);
});

test('dose explanation is deterministic', () => {
  const first = explainSlotDose({ scenarioId: 'dust', minutes: 660, zone: 'filtered-gym' });
  const second = explainSlotDose({ scenarioId: 'dust', minutes: 660, zone: 'filtered-gym' });
  assert.deepEqual(first, second);
});

test('dose explanation handles all four scenarios', () => {
  for (const id of ['wildfire', 'ozone', 'dust', 'clean']) {
    const explanation = explainSlotDose({ scenarioId: id, minutes: 600 });
    assert.equal(explanation.scenarioId, id);
    assert.equal(explanation.steps.length, 4);
    assert.ok(Number.isFinite(explanation.totalDoseUg));
  }
});

test('dose explanation handles all zones', () => {
  for (const zone of ['outdoor-blacktop', 'shaded-field', 'filtered-gym', 'hepa-classroom']) {
    const explanation = explainSlotDose({ scenarioId: 'wildfire', minutes: 420, zone });
    assert.equal(explanation.zone, zone);
    assert.ok(Number.isFinite(explanation.totalDoseUg));
  }
});

test('dose explanation every step has label, formula, inputs, result, and note', () => {
  const explanation = explainSlotDose({ scenarioId: 'wildfire', minutes: 420 });
  for (const step of explanation.steps) {
    assert.equal(typeof step.label, 'string');
    assert.ok(step.label.length > 0);
    assert.equal(typeof step.formula, 'string');
    assert.ok(step.formula.length > 0);
    assert.equal(typeof step.inputs, 'object');
    assert.equal(typeof step.result, 'object');
    assert.equal(typeof step.note, 'string');
    assert.ok(step.note.length > 0);
  }
});

test('dose explanation clean scenario has low PM2.5 dose', () => {
  const explanation = explainSlotDose({ scenarioId: 'clean', minutes: 600 });
  assert.ok(explanation.pm25DoseUg < 5);
});

test('dose explanation synthetic flag is true', () => {
  const explanation = explainSlotDose({ scenarioId: 'wildfire', minutes: 420 });
  assert.equal(explanation.synthetic, true);
});

test('dose explanation vigorous activity yields higher dose than resting', () => {
  const resting = explainSlotDose({ scenarioId: 'wildfire', minutes: 420, activity: 'Resting/Reading' });
  const vigorous = explainSlotDose({ scenarioId: 'wildfire', minutes: 420, activity: 'Vigorous PE/Sports' });
  assert.ok(vigorous.totalDoseUg > resting.totalDoseUg);
});

test('dose explanation time label uses day-boundary aware formatting', () => {
  const explanation = explainSlotDose({ scenarioId: 'clean', minutes: 1440 });
  assert.equal(explanation.timeLabel, '24:00');
});

test('dose explanation step 4 dose hand-calculation matches formula', () => {
  const explanation = explainSlotDose({ scenarioId: 'wildfire', minutes: 420, zone: 'outdoor-blacktop', ageBand: 'Ages 9-12', activity: 'Resting/Reading' });
  const step4 = explanation.steps[3];
  const expectedPM25 = step4.inputs.pm25UgM3 * step4.inputs.minuteVentilationLMin * step4.inputs.durationMinutes / 1000;
  assert.ok(Math.abs(step4.result.pm25DoseUg - expectedPM25) < 1e-9);
});

// ---------------------------------------------------------------------------
// Defensive input hardening
// ---------------------------------------------------------------------------

test('decision summary treats null and non-object input as empty options', () => {
  const baseline = buildDecisionSummary();
  assert.deepEqual(buildDecisionSummary(null), baseline);
  for (const value of [42, 'wildfire', true]) {
    assert.deepEqual(buildDecisionSummary(value), baseline);
  }
});

test('dose explanation treats null and non-object input as empty options', () => {
  const baseline = explainSlotDose();
  assert.deepEqual(explainSlotDose(null), baseline);
  for (const value of [42, 'wildfire', true]) {
    assert.deepEqual(explainSlotDose(value), baseline);
  }
});

test('sensitivity curve treats null and non-object input as empty options', () => {
  const baseline = filtrationSensitivityCurve();
  assert.deepEqual(filtrationSensitivityCurve(null), baseline);
  for (const value of [42, 'wildfire', true]) {
    assert.deepEqual(filtrationSensitivityCurve(value), baseline);
  }
});

test('sensitivity curve never emits non-finite values for non-finite outdoor PM2.5', () => {
  for (const outdoorPM25 of [Infinity, -Infinity, NaN]) {
    const curve = filtrationSensitivityCurve({ outdoorPM25 });
    assert.ok(Number.isFinite(curve.outdoorPM25), 'echoed outdoorPM25 must be finite');
    assert.equal(curve.points.length, 15);
    for (const point of curve.points) {
      for (const key of ['indoorPM25', 'ioRatio', 'totalCADRM3H', 'doseSavedPercent', 'doseSavedUg', 'filteredDoseUg', 'baselineDoseUg']) {
        assert.ok(Number.isFinite(point[key]), key + ' must be finite for outdoorPM25 ' + outdoorPM25);
      }
    }
    assert.ok(Number.isFinite(curve.maxDoseSavedPercent), 'maxDoseSavedPercent must be finite');
    assert.ok(Number.isFinite(curve.minIndoorPM25), 'minIndoorPM25 must be finite');
    assert.ok(Number.isFinite(curve.maxIndoorPM25), 'maxIndoorPM25 must be finite');
  }
});

test('sensitivity curve normalizes echoed fields', () => {
  const curve = filtrationSensitivityCurve({
    outdoorPM25: 50,
    ageBand: 'ages-5-8',
    activity: 'active',
    durationMinutes: 'abc'
  });
  assert.equal(curve.outdoorPM25, 50);
  assert.equal(curve.ageBand, 'Ages 5-8');
  assert.equal(curve.activity, 'Active Playground');
  assert.equal(curve.durationMinutes, 0);
  const fallback = filtrationSensitivityCurve({ ageBand: 'bogus', activity: 'bogus', durationMinutes: -5, outdoorPM25: -10 });
  assert.equal(fallback.ageBand, 'Ages 9-12');
  assert.equal(fallback.activity, 'Resting/Reading');
  assert.equal(fallback.durationMinutes, 0);
  assert.equal(fallback.outdoorPM25, 0);
});
