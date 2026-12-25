import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVITY_TIER_LIST,
  AGE_BAND_LIST,
  CORSI_ROSENTHAL_CADR_M3H,
  HEPA_CADR_M3H,
  HVAC_PROFILES,
  calculateInhaledDose,
  filtrationCADR,
  filtrationScenario,
  getVentilation,
  inhaledDose,
  indoorConcentrationAtTime,
  massBalanceSteadyState,
  timeToClear50PercentMinutes
} from '../src/engine/exposure.js';

test('three synthetic pediatric age bands are available', () => {
  assert.deepEqual(AGE_BAND_LIST.map((band) => band.label), ['Ages 5-8', 'Ages 9-12', 'Ages 13-17']);
});

test('four activity tiers are available', () => {
  assert.deepEqual(ACTIVITY_TIER_LIST.map((tier) => tier.label), ['Resting/Reading', 'Walking/Light Recess', 'Active Playground', 'Vigorous PE/Sports']);
});

for (const band of AGE_BAND_LIST) {
  for (const tier of ACTIVITY_TIER_LIST) {
    test(band.label + ' ventilation for ' + tier.label, () => {
      const result = getVentilation(band.label, tier.label);
      assert.equal(result.weightKg, band.weightKg);
      assert.equal(result.minuteVentilationLMin, band.restingVentilationLMin * tier.multiplier);
      assert.equal(result.ventilationLMinPerKg, result.minuteVentilationLMin / band.weightKg);
      assert.ok(result.minuteVentilationLMin > 0);
    });
  }
}

for (const band of AGE_BAND_LIST) {
  test(band.label + ' ventilation rises with activity intensity', () => {
    const values = ACTIVITY_TIER_LIST.map((tier) => getVentilation(band.label, tier.label).minuteVentilationLMin);
    for (let index = 1; index < values.length; index += 1) assert.ok(values[index] > values[index - 1]);
  });
}

for (const band of AGE_BAND_LIST) {
  test(band.label + ' vigorous ventilation multiplies reading by 5.2', () => {
    const resting = getVentilation(band.label, 'Resting/Reading');
    const vigorous = getVentilation(band.label, 'Vigorous PE/Sports');
    assert.ok(Math.abs(vigorous.minuteVentilationLMin / resting.minuteVentilationLMin - 5.2) < 1e-12);
    assert.ok(Math.abs(vigorous.ventilationLMinPerKg / resting.ventilationLMinPerKg - 5.2) < 1e-12);
  });
}

const doseCases = [
  [10, 6, 30, 25, 1.8],
  [35, 12, 60, 38, 25.2],
  [0, 20, 30, 38, 0],
  [5.4, 7.5, 30, 38, 1.215],
  [100, 0, 30, 38, 0],
  [100, 10, 0, 38, 0]
];
for (const [concentration, ventilation, duration, weight, expected] of doseCases) {
  test('inhaled dose hand calculation ' + concentration + ' ' + ventilation + ' ' + duration, () => {
    const result = calculateInhaledDose(concentration, ventilation, duration, weight);
    assert.ok(Math.abs(result.doseUg - expected) < 1e-9);
    assert.ok(Math.abs(result.volumeM3 - ventilation * duration / 1000) < 1e-12);
    assert.ok(Math.abs(result.doseUgPerKg - expected / weight) < 1e-12);
  });
}

test('dose doubles when duration doubles', () => {
  const short = calculateInhaledDose(20, 10, 30, 40);
  const long = calculateInhaledDose(20, 10, 60, 40);
  assert.equal(long.doseUg, short.doseUg * 2);
});

test('dose per kg falls as reference weight rises', () => {
  const light = calculateInhaledDose(20, 10, 30, 25);
  const heavy = calculateInhaledDose(20, 10, 30, 50);
  assert.equal(heavy.doseUg, light.doseUg);
  assert.equal(heavy.doseUgPerKg, light.doseUgPerKg / 2);
});

test('object dose API uses pediatric ventilation', () => {
  const result = inhaledDose({ concentration: 10, ageBand: 'Ages 9-12', activity: 'Resting/Reading', durationMinutes: 60 });
  assert.equal(result.concentrationUgM3, 10);
  assert.equal(result.minuteVentilationLMin, 7.5);
  assert.equal(result.doseUg, 4.5);
});

test('object dose API converts ozone ppb to ug/m3', () => {
  const result = inhaledDose({ pollutant: 'ozone', ozonePpb: 50, ageBand: 'Ages 9-12', activity: 'Resting/Reading', durationMinutes: 30 });
  assert.ok(result.concentrationUgM3 > 98);
  assert.ok(result.doseUg > 0);
});

test('HVAC profiles have ordered filtration credit', () => {
  assert.equal(HVAC_PROFILES.None.efficiency, 0);
  assert.ok(HVAC_PROFILES['MERV-8'].efficiency > HVAC_PROFILES.None.efficiency);
  assert.ok(HVAC_PROFILES['MERV-13'].efficiency > HVAC_PROFILES['MERV-8'].efficiency);
});

test('Corsi-Rosenthal and HEPA CADR constants are positive', () => {
  assert.equal(CORSI_ROSENTHAL_CADR_M3H, 300);
  assert.equal(HEPA_CADR_M3H, 250);
});

for (let units = 0; units <= 4; units += 1) {
  test('portable CADR is linear at ' + units + ' units', () => {
    const result = filtrationCADR({ portableUnits: units, hvac: 'None', roomVolumeM3: 200 });
    assert.equal(result.portableCADRM3H, units * CORSI_ROSENTHAL_CADR_M3H);
    assert.equal(result.totalCADRM3H, units * CORSI_ROSENTHAL_CADR_M3H);
  });
}

test('portable CADR increases monotonically', () => {
  const values = Array.from({ length: 5 }, (_, units) => filtrationCADR({ portableUnits: units }).totalCADRM3H);
  for (let index = 1; index < values.length; index += 1) assert.ok(values[index] > values[index - 1]);
});

test('HEPA units use their own CADR rating', () => {
  const result = filtrationCADR({ portableUnits: 2, cleanerType: 'HEPA', hvac: 'None' });
  assert.equal(result.portableCADRM3H, 500);
});

test('HVAC CADR uses flow times efficiency', () => {
  const result = filtrationCADR({ hvac: 'MERV-13', hvacFlowM3H: 600, portableUnits: 0 });
  assert.equal(result.hvacCADRM3H, 510);
});

test('larger rooms reduce CADR per volume', () => {
  const small = filtrationCADR({ portableUnits: 2, roomVolumeM3: 100 });
  const large = filtrationCADR({ portableUnits: 2, roomVolumeM3: 400 });
  assert.equal(large.cadPerVolume, small.cadPerVolume / 4);
});

test('portable unit input is limited to four', () => {
  assert.equal(filtrationCADR({ portableUnits: 99 }).portableUnits, 4);
});

const balance = massBalanceSteadyState({
  outdoorPM25: 100,
  ach: 2,
  penetration: 0.5,
  deposition: 0.25,
  hvac: 'None',
  hvacFlowM3H: 0,
  portableUnits: 0,
  roomVolumeM3: 200
});

test('mass balance matches a hand calculated steady state', () => {
  assert.ok(Math.abs(balance.indoorPM25 - 100 / 2.25) < 1e-9);
  assert.equal(balance.removalRatePerHour, 2.25);
  assert.equal(balance.sourceRateUgM3PerHour, 100);
});

test('mass balance reports the I/O ratio', () => {
  assert.ok(Math.abs(balance.ioRatio - (100 / 2.25) / 100) < 1e-9);
});

test('mass balance supports the outdoorConcentration alias', () => {
  assert.equal(massBalanceSteadyState({ outdoorConcentration: 100 }).outdoorPM25, 100);
});

test('zero outdoor concentration gives zero steady-state indoor concentration', () => {
  const result = massBalanceSteadyState({ outdoorPM25: 0, portableUnits: 4 });
  assert.equal(result.indoorPM25, 0);
  assert.equal(result.ioRatio, 0);
});

test('zero removal and zero source is finite', () => {
  const result = massBalanceSteadyState({ outdoorPM25: 100, ach: 0, deposition: 0, hvac: 'None', hvacFlowM3H: 0 });
  assert.equal(result.indoorPM25, 0);
  assert.equal(result.removalRatePerHour, 0);
});

test('MERV-13 lowers steady-state PM2.5', () => {
  const none = massBalanceSteadyState({ outdoorPM25: 100, hvac: 'None', hvacFlowM3H: 600 });
  const merv = massBalanceSteadyState({ outdoorPM25: 100, hvac: 'MERV-13', hvacFlowM3H: 600 });
  assert.ok(merv.indoorPM25 < none.indoorPM25);
});

test('portable filters lower steady-state PM2.5 monotonically', () => {
  const values = Array.from({ length: 5 }, (_, units) => massBalanceSteadyState({ outdoorPM25: 100, portableUnits: units }).indoorPM25);
  for (let index = 1; index < values.length; index += 1) assert.ok(values[index] < values[index - 1]);
});

test('higher infiltration raises indoor concentration when penetration is fixed', () => {
  const low = massBalanceSteadyState({ outdoorPM25: 100, ach: 0.5, penetration: 0.8 });
  const high = massBalanceSteadyState({ outdoorPM25: 100, ach: 2, penetration: 0.8 });
  assert.ok(high.indoorPM25 > low.indoorPM25);
});

test('higher deposition lowers indoor concentration', () => {
  const low = massBalanceSteadyState({ outdoorPM25: 100, deposition: 0.1 });
  const high = massBalanceSteadyState({ outdoorPM25: 100, deposition: 0.8 });
  assert.ok(high.indoorPM25 < low.indoorPM25);
});

test('half life matches the exponential removal equation', () => {
  const options = { ach: 1.5, deposition: 0.25, hvac: 'MERV-13', hvacFlowM3H: 600, portableUnits: 2, roomVolumeM3: 240 };
  const rate = massBalanceSteadyState(options).removalRatePerHour;
  assert.ok(Math.abs(timeToClear50PercentMinutes(options) - Math.log(2) / rate * 60) < 1e-9);
});

test('half life is infinite with no removal', () => {
  assert.equal(timeToClear50PercentMinutes({ ach: 0, deposition: 0, hvac: 'None', hvacFlowM3H: 0 }), Infinity);
});

test('exponential decay starts at the initial concentration', () => {
  const result = indoorConcentrationAtTime({ initialIndoorPM25: 80, outdoorPM25: 0, hours: 0, ach: 1, deposition: 0.2 });
  assert.equal(result.indoorPM25, 80);
});

test('exponential decay approaches steady state', () => {
  const result = indoorConcentrationAtTime({ initialIndoorPM25: 80, outdoorPM25: 20, hours: 100, ach: 1, deposition: 0.2 });
  assert.ok(Math.abs(result.indoorPM25 - result.steadyStatePM25) < 1e-6);
});

test('exponential decay loses half the initial excess at the half life', () => {
  const options = { initialIndoorPM25: 80, outdoorPM25: 0, ach: 1.5, deposition: 0.25, hvac: 'None', hvacFlowM3H: 0 };
  const minutes = timeToClear50PercentMinutes(options);
  const result = indoorConcentrationAtTime({ ...options, hours: minutes / 60 });
  assert.ok(Math.abs(result.indoorPM25 - 40) < 1e-9);
});

test('filtration scenario reports exact dose saved', () => {
  const result = filtrationScenario({ outdoorPM25: 100, hvac: 'MERV-13', hvacFlowM3H: 600, portableUnits: 2, ageBand: 'Ages 9-12', activity: 'Active Playground', durationMinutes: 60 });
  assert.ok(result.baselineDoseUg > result.filteredDoseUg);
  assert.equal(result.doseSavedUg, result.baselineDoseUg - result.filteredDoseUg);
  assert.equal(result.doseSavedPercent, result.doseSavedUg / result.baselineDoseUg * 100);
});

test('filtration scenario is zero when no filtration is selected', () => {
  const result = filtrationScenario({ outdoorPM25: 100, hvac: 'None', hvacFlowM3H: 0, portableUnits: 0 });
  assert.equal(result.doseSavedPercent, 0);
});

test('filtration scenario handles zero outdoor dose without division by zero', () => {
  const result = filtrationScenario({ outdoorPM25: 0, hvac: 'MERV-13', portableUnits: 4 });
  assert.equal(result.doseSavedPercent, 0);
  assert.equal(result.doseSavedUg, 0);
});

test('filtration scenario returns finite half life for normal rooms', () => {
  const result = filtrationScenario({ outdoorPM25: 100, portableUnits: 2 });
  assert.ok(Number.isFinite(result.timeToClear50PercentMinutes));
  assert.ok(result.timeToClear50PercentMinutes > 0);
});

test('age band aliases resolve to the same ventilation', () => {
  assert.equal(getVentilation('ages-9-12', 'resting').minuteVentilationLMin, getVentilation('Ages 9-12', 'Resting/Reading').minuteVentilationLMin);
});

test('unknown activity falls back to resting safely', () => {
  assert.equal(getVentilation('Ages 9-12', 'unknown').activity, 'Resting/Reading');
});
