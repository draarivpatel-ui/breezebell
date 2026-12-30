import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DAY_SLOTS,
  DEFAULT_BELL_SCHEDULE,
  SCHOOL_SLOTS,
  SCENARIOS,
  ZONES,
  ZONE_LIST,
  buildDefaultSchedule,
  dayTimeLabel,
  evaluateSchedule,
  getDayCurve,
  getScenario,
  minutesToTime,
  optimizeSchedule,
  recommendationForSample,
  reorderBlock,
  runPreset,
  sampleScenario,
  scheduleBlocks,
  timeToMinutes,
  withBlockZone
} from '../src/engine/scheduler.js';

const presets = Object.fromEntries(SCENARIOS.map((scenario) => [scenario.id, runPreset(scenario.id)]));

test('time formatting covers midnight and school boundaries', () => {
  assert.equal(minutesToTime(0), '00:00');
  assert.equal(minutesToTime(420), '07:00');
  assert.equal(minutesToTime(1020), '17:00');
  assert.equal(minutesToTime(1440), '00:00');
});

test('day time label renders the end of day as 24:00 instead of wrapping to 00:00', () => {
  assert.equal(dayTimeLabel(0), '00:00');
  assert.equal(dayTimeLabel(420), '07:00');
  assert.equal(dayTimeLabel(600), '10:00');
  assert.equal(dayTimeLabel(1410), '23:30');
  assert.equal(dayTimeLabel(1440), '24:00');
});

test('day time label matches minutesToTime for every half-hour slot inside the day', () => {
  for (let minutes = 0; minutes < 1440; minutes += 30) {
    assert.equal(dayTimeLabel(minutes), minutesToTime(minutes));
  }
});

test('day time label treats the inspect slider maximum as the 24:00 boundary', () => {
  assert.equal(dayTimeLabel(1440), '24:00');
  assert.notEqual(dayTimeLabel(1440), minutesToTime(1440));
});

test('time parsing round trips school times', () => {
  for (const time of ['07:00', '08:30', '13:30', '17:00']) {
    assert.equal(minutesToTime(timeToMinutes(time)), time);
  }
});

test('invalid time format is rejected', () => {
  assert.throws(() => timeToMinutes('7am'), RangeError);
});

test('day curve has 48 half-hour slots', () => {
  assert.equal(DAY_SLOTS.length, 48);
  assert.equal(getDayCurve('clean').length, 48);
});

test('school day has 20 half-hour slots', () => {
  assert.equal(SCHOOL_SLOTS.length, 20);
  assert.equal(SCHOOL_SLOTS[0].time, '07:00');
  assert.equal(SCHOOL_SLOTS[19].time, '16:30');
});

test('four curated scenarios are present', () => {
  assert.deepEqual(SCENARIOS.map((scenario) => scenario.id), ['wildfire', 'ozone', 'dust', 'clean']);
});

test('every scenario is explicitly synthetic', () => {
  assert.ok(SCENARIOS.every((scenario) => scenario.synthetic === true));
});

test('scenario aliases resolve to canonical IDs', () => {
  assert.equal(getScenario('smoke').id, 'wildfire');
  assert.equal(getScenario('highway').id, 'ozone');
  assert.equal(getScenario('arid').id, 'dust');
  assert.equal(getScenario('baseline').id, 'clean');
});

test('scenario objects resolve without falling back to wildfire', () => {
  assert.equal(getScenario(SCENARIOS[1]).id, 'ozone');
  assert.equal(sampleScenario(SCENARIOS[1], 900).ozonePpb, 88);
});

test('wildfire morning starts at 98 ug/m3', () => {
  assert.equal(sampleScenario('wildfire', 420).pm25, 98);
});

test('wildfire smoke clears to 15 ug/m3 by 13:30', () => {
  assert.equal(sampleScenario('wildfire', 810).pm25, 15);
});

test('wildfire afternoon is cleaner than morning', () => {
  assert.ok(sampleScenario('wildfire', 900).pm25 < sampleScenario('wildfire', 420).pm25);
});

test('ozone scenario has a clean 08:00 morning', () => {
  const sample = sampleScenario('ozone', 480);
  assert.equal(sample.pm25, 8);
  assert.equal(sample.ozonePpb ?? sample.ozonePpb, 34);
});

test('ozone scenario peaks at 88 ppb at 15:00', () => {
  assert.equal(sampleScenario('ozone', 900).ozonePpb, 88);
});

test('ozone morning is cleaner than afternoon', () => {
  assert.ok(sampleScenario('ozone', 480).ozonePpb < sampleScenario('ozone', 900).ozonePpb);
});

test('dust front reaches 265 ug/m3 PM10 at 11:00', () => {
  assert.equal(sampleScenario('dust', 660).pm10, 265);
});

test('dust front persists through midday', () => {
  assert.equal(sampleScenario('dust', 720).pm10, 265);
  assert.equal(sampleScenario('dust', 780).pm10, 265);
});

test('dust front recedes after 13:30', () => {
  assert.ok(sampleScenario('dust', 900).pm10 < sampleScenario('dust', 660).pm10);
});

test('clean scenario holds PM2.5 at 5.4 all day', () => {
  assert.ok(getDayCurve('clean').every((point) => point.pm25 === 5.4));
});

test('clean scenario holds ozone at 28 ppb all day', () => {
  assert.ok(getDayCurve('clean').every((point) => point.ozonePpb === 28));
});

test('scenario curves include temperature and humidity', () => {
  const sample = sampleScenario('dust', 720);
  assert.ok(sample.temperatureC > 0);
  assert.ok(sample.humidity >= 0 && sample.humidity <= 100);
});

test('curve interpolation is deterministic at half-hour points', () => {
  assert.deepEqual(sampleScenario('wildfire', 525), sampleScenario('wildfire', 525));
});

test('default schedule covers every school slot', () => {
  const schedule = buildDefaultSchedule();
  assert.equal(schedule.length, 20);
  assert.equal(schedule[0].minutes, 420);
  assert.equal(schedule[19].end, 1020);
});

test('default schedule has contiguous half-hour slots', () => {
  const schedule = buildDefaultSchedule();
  for (let index = 1; index < schedule.length; index += 1) {
    assert.equal(schedule[index].minutes, schedule[index - 1].end);
    assert.equal(schedule[index].durationMinutes, 30);
  }
});

test('default schedule contains outdoor and indoor blocks', () => {
  const schedule = buildDefaultSchedule();
  assert.ok(schedule.some((slot) => !ZONES[slot.zone].indoor));
  assert.ok(schedule.some((slot) => ZONES[slot.zone].indoor));
});

test('default schedule has eleven named blocks', () => {
  assert.equal(scheduleBlocks(DEFAULT_BELL_SCHEDULE).length, 11);
});

test('four campus zones are available', () => {
  assert.deepEqual(ZONE_LIST.map((zone) => zone.label), ['Outdoor Blacktop', 'Shaded Field', 'Filtered Gym', 'HEPA Classroom']);
});

test('indoor zones have physical mass-balance parameters', () => {
  for (const zone of ZONE_LIST.filter((item) => item.indoor)) {
    assert.ok(zone.roomVolumeM3 > 0);
    assert.ok(zone.hvacFlowM3H > 0);
    assert.ok(zone.ozoneRatio > 0 && zone.ozoneRatio < 1);
  }
});

test('outdoor zones do not receive filtration credit', () => {
  for (const zone of ZONE_LIST.filter((item) => !item.indoor)) {
    assert.equal(zone.indoor, false);
  }
});

for (const scenario of SCENARIOS) {
  test(scenario.id + ' default evaluation has finite dose accounting', () => {
    const evaluation = evaluateSchedule({ scenarioId: scenario.id, schedule: DEFAULT_BELL_SCHEDULE });
    assert.equal(evaluation.slots.length, 20);
    assert.ok(Number.isFinite(evaluation.pm25DoseUg));
    assert.ok(Number.isFinite(evaluation.ozoneDoseUg));
    assert.ok(Number.isFinite(evaluation.pm10DoseUg));
    assert.ok(evaluation.totalDoseUg > 0);
  });
}

for (const scenario of SCENARIOS) {
  test(scenario.id + ' evaluation sums slot PM2.5 dose', () => {
    const evaluation = evaluateSchedule({ scenarioId: scenario.id, schedule: DEFAULT_BELL_SCHEDULE });
    const sum = evaluation.slots.reduce((total, slot) => total + slot.pm25DoseUg, 0);
    assert.ok(Math.abs(sum - evaluation.pm25DoseUg) < 1e-8);
  });
}

test('wildfire optimizer lowers PM2.5 dose', () => {
  const result = presets.wildfire;
  assert.ok(result.optimizedEvaluation.pm25DoseUg < result.defaultEvaluation.pm25DoseUg);
  assert.ok(result.reduction.pm25Percent > 0);
});

test('wildfire optimizer moves PE to the cleaner afternoon', () => {
  const pe = presets.wildfire.optimizedSchedule.filter((slot) => slot.activity === 'Vigorous PE/Sports');
  assert.ok(pe.length > 0);
  assert.ok(pe.every((slot) => slot.minutes >= 810));
});

test('wildfire optimizer reports ozone savings', () => {
  assert.ok(presets.wildfire.reduction.ozonePercent > 0);
});

test('wildfire optimized schedule remains inside school hours', () => {
  assert.ok(presets.wildfire.optimizedSchedule.every((slot) => slot.minutes >= 420 && slot.end <= 1020));
});

test('ozone optimizer lowers ozone dose', () => {
  const result = presets.ozone;
  assert.ok(result.optimizedEvaluation.ozoneDoseUg < result.defaultEvaluation.ozoneDoseUg);
  assert.ok(result.reduction.ozonePercent > 0);
});

test('ozone optimizer moves vigorous sports to the morning', () => {
  const pe = presets.ozone.optimizedSchedule.filter((slot) => slot.activity === 'Vigorous PE/Sports');
  assert.ok(pe.length > 0);
  assert.ok(pe.every((slot) => slot.minutes >= 510 && slot.minutes < 600));
});

test('ozone optimizer lowers PM2.5 dose as well', () => {
  assert.ok(presets.ozone.optimizedEvaluation.pm25DoseUg < presets.ozone.defaultEvaluation.pm25DoseUg);
});

test('ozone strategy names the morning window', () => {
  assert.match(presets.ozone.strategy, /08:30 to 10:00/);
});

test('dust optimizer uses two portable units by default', () => {
  assert.equal(presets.dust.optimizedOptions.portableUnits, 2);
});

test('dust optimizer lowers PM10 dose', () => {
  assert.ok(presets.dust.optimizedEvaluation.pm10DoseUg < presets.dust.defaultEvaluation.pm10DoseUg);
  assert.ok(presets.dust.reduction.pm10Percent > 0);
});

test('dust optimizer lowers PM2.5 dose', () => {
  assert.ok(presets.dust.optimizedEvaluation.pm25DoseUg < presets.dust.defaultEvaluation.pm25DoseUg);
});

test('dust strategy names Corsi-Rosenthal boxes', () => {
  assert.match(presets.dust.strategy, /two Corsi-Rosenthal boxes/);
});

test('clean optimizer does not cry wolf', () => {
  const result = presets.clean;
  assert.equal(result.changedSlots, 0);
  assert.equal(result.reduction.pm25Percent, 0);
  assert.equal(result.reduction.ozonePercent, 0);
  assert.deepEqual(result.optimizedSchedule, result.defaultSchedule);
});

test('clean recommendation celebrates outdoor play', () => {
  assert.match(presets.clean.strategy, /Keep outdoor play/);
  assert.match(presets.clean.strategy, /Go Full Outdoor/);
});

test('all optimized schedules preserve twenty slots', () => {
  for (const result of Object.values(presets)) assert.equal(result.optimizedSchedule.length, 20);
});

test('all optimized schedules preserve block identities', () => {
  for (const result of Object.values(presets)) {
    const before = result.defaultSchedule.map((slot) => slot.blockId).sort();
    const after = result.optimizedSchedule.map((slot) => slot.blockId).sort();
    assert.deepEqual(after, before);
  }
});

test('all default presets have distinct scenario names', () => {
  assert.equal(new Set(Object.values(presets).map((result) => result.defaultEvaluation.scenarioName)).size, 4);
});

test('reduction identity holds for PM2.5', () => {
  for (const result of Object.values(presets)) {
    assert.ok(Math.abs(result.reduction.pm25.saved - (result.defaultEvaluation.pm25DoseUg - result.optimizedEvaluation.pm25DoseUg)) < 1e-8);
  }
});

test('reduction identity holds for ozone', () => {
  for (const result of Object.values(presets)) {
    assert.ok(Math.abs(result.reduction.ozone.saved - (result.defaultEvaluation.ozoneDoseUg - result.optimizedEvaluation.ozoneDoseUg)) < 1e-8);
  }
});

test('reorderBlock preserves all slots', () => {
  const reordered = reorderBlock(DEFAULT_BELL_SCHEDULE, 'pe', 1);
  assert.equal(reordered.length, DEFAULT_BELL_SCHEDULE.length);
  assert.deepEqual(reordered.map((slot) => slot.blockId).sort(), DEFAULT_BELL_SCHEDULE.map((slot) => slot.blockId).sort());
});

test('reorderBlock retimes moved blocks', () => {
  const reordered = reorderBlock(DEFAULT_BELL_SCHEDULE, 'pe', 0);
  assert.equal(reordered[0].blockId, 'pe');
  assert.equal(reordered[0].minutes, 420);
});

test('withBlockZone changes only the requested block', () => {
  const changed = withBlockZone(DEFAULT_BELL_SCHEDULE, 'pe', 'filtered-gym');
  assert.ok(changed.filter((slot) => slot.blockId === 'pe').every((slot) => slot.zone === 'filtered-gym'));
  assert.ok(changed.every((slot, index) => slot.blockId === 'pe' || slot.zone === DEFAULT_BELL_SCHEDULE[index].zone));
});

test('clone-like default builder does not mutate the frozen default', () => {
  const first = buildDefaultSchedule();
  first[0].zone = 'filtered-gym';
  assert.equal(DEFAULT_BELL_SCHEDULE[0].zone, 'hepa-classroom');
});

test('clean recommendation is Go Full Outdoor', () => {
  assert.equal(recommendationForSample(sampleScenario('clean', 600), 'Active Playground'), 'Go Full Outdoor');
});

test('wildfire recommendation triggers an action alert', () => {
  assert.equal(recommendationForSample(sampleScenario('wildfire', 420), 'Active Playground'), 'Indoor + Asthma Action Alert');
});

test('ozone peak triggers an action alert for vigorous activity', () => {
  assert.equal(recommendationForSample(sampleScenario('ozone', 900), 'Vigorous PE/Sports'), 'Indoor + Asthma Action Alert');
});

test('moderate air recommends shortening intensity', () => {
  const sample = { ...sampleScenario('clean', 600), pm25: 20, aqi: { aqi: 75 } };
  assert.equal(recommendationForSample(sample, 'Walking/Light Recess'), 'Shorten & Reduce Intensity');
});

test('preset results are deterministic', () => {
  assert.deepEqual(runPreset('dust'), presets.dust);
});

test('optimization is deterministic for a custom age band', () => {
  const first = optimizeSchedule({ scenarioId: 'ozone', ageBand: 'Ages 5-8' });
  const second = optimizeSchedule({ scenarioId: 'ozone', ageBand: 'Ages 5-8' });
  assert.deepEqual(first, second);
});

for (const band of ['Ages 5-8', 'Ages 9-12', 'Ages 13-17']) {
  test('wildfire optimization supports ' + band, () => {
    const result = runPreset('wildfire', { ageBand: band });
    assert.equal(result.defaultEvaluation.ageBand, band);
    assert.ok(Number.isFinite(result.optimizedEvaluation.pm25DoseUgPerKg));
    assert.ok(result.reduction.pm25Percent >= 0);
  });
}

test('custom filtration is applied to both schedule evaluations', () => {
  const result = runPreset('dust', { hvac: 'MERV-13', portableUnits: 4 });
  assert.equal(result.defaultOptions.portableUnits, 4);
  assert.equal(result.optimizedOptions.portableUnits, 4);
});

test('schedule evaluation reports outdoor minutes', () => {
  const result = evaluateSchedule({ scenarioId: 'clean', schedule: DEFAULT_BELL_SCHEDULE });
  assert.equal(result.outdoorMinutes + result.filteredIndoorMinutes, 600);
});
