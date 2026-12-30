import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildActionCard,
  buildAuditBundle,
  buildCsvDoseLog,
  buildDetailedCsvDoseLog,
  serializeAuditBundle
} from '../src/engine/exports.js';
import { runPreset } from '../src/engine/scheduler.js';

const result = runPreset('wildfire');
const fakeValidation = {
  algorithm: 'softmax multinomial logistic regression',
  seed: 123,
  trainingCount: 480,
  heldOutCount: 160,
  metrics: { accuracy: 0.9, macroF1: 0.8, brierScore: 0.1 },
  baseline: { accuracy: 0.5, macroF1: 0.4, brierScore: 0.8 },
  advantage: { accuracy: 0.4, macroF1: 0.4, brierScore: 0.7 },
  calibrationNote: 'Synthetic calibration note.',
  limitations: ['Synthetic data only.']
};

test('English action card has a title and scenario', () => {
  const card = buildActionCard(result, 'en');
  assert.match(card, /BreezeBell Teacher & Parent Action Card/);
  assert.match(card, /Wildfire Smoke Morning/);
});

test('English action card reports PM2.5 dose and savings', () => {
  const card = buildActionCard(result, 'en');
  assert.match(card, /Default schedule inhaled PM2.5 dose/);
  assert.match(card, /PM2.5 dose saved/);
  assert.match(card, /Ozone dose saved/);
});

test('English action card includes the educational disclaimer', () => {
  assert.match(buildActionCard(result), /not medical advice/);
});

test('English action card states that data is synthetic', () => {
  assert.match(buildActionCard(result), /No real child records/);
});

test('Spanish action card is available', () => {
  const card = buildActionCard(result, 'es');
  assert.match(card, /Tarjeta de acción para maestros y familias/);
  assert.match(card, /Escenario sintético/);
  assert.match(card, /Reducción de PM2.5/);
});

test('Spanish action card includes its disclaimer', () => {
  assert.match(buildActionCard(result, 'es'), /No es consejo médico/);
});

test('unknown action card language falls back to English', () => {
  assert.match(buildActionCard(result, 'fr'), /Teacher & Parent Action Card/);
});

test('action card generation is deterministic', () => {
  assert.equal(buildActionCard(result), buildActionCard(result));
});

test('audit bundle has the expected schema', () => {
  const bundle = buildAuditBundle(result, fakeValidation);
  assert.equal(bundle.app, 'BreezeBell');
  assert.equal(bundle.schemaVersion, 1);
  assert.equal(bundle.syntheticData, true);
});

test('audit bundle includes both schedule evaluations', () => {
  const bundle = buildAuditBundle(result);
  assert.equal(bundle.default.pm25DoseUg, result.defaultEvaluation.pm25DoseUg);
  assert.equal(bundle.optimized.pm25DoseUg, result.optimizedEvaluation.pm25DoseUg);
});

test('audit bundle includes schedules and reduction', () => {
  const bundle = buildAuditBundle(result);
  assert.equal(bundle.defaultSchedule.length, 20);
  assert.equal(bundle.optimizedSchedule.length, 20);
  assert.equal(bundle.reduction.pm25.percent, result.reduction.pm25.percent);
});

test('audit bundle includes held-out metrics when supplied', () => {
  const bundle = buildAuditBundle(result, fakeValidation);
  assert.equal(bundle.mlValidation.trainingCount, 480);
  assert.equal(bundle.mlValidation.metrics.accuracy, 0.9);
});

test('audit JSON is parseable', () => {
  const parsed = JSON.parse(serializeAuditBundle(result, fakeValidation));
  assert.equal(parsed.app, 'BreezeBell');
});

test('audit JSON is deterministic', () => {
  assert.equal(serializeAuditBundle(result, fakeValidation), serializeAuditBundle(result, fakeValidation));
});

test('hourly CSV has the expected header', () => {
  const csv = buildCsvDoseLog(result);
  assert.match(csv.split('\n')[0], /schedule,row_type,time,block,zone,activity,interval_minutes/);
  assert.match(csv.split('\n')[0], /pm25_dose_ug,ozone_dose_ug,pm10_dose_ug/);
});

test('hourly CSV has ten hours for each schedule', () => {
  const rows = buildCsvDoseLog(result).trim().split('\n');
  assert.equal(rows.length, 21);
  assert.equal(rows.filter((row) => row.includes(',hour,')).length, 20);
});

test('hourly CSV includes default and optimized rows', () => {
  const csv = buildCsvDoseLog(result);
  assert.match(csv, /default,hour,07:00-08:00/);
  assert.match(csv, /optimized,hour,07:00-08:00/);
});

test('detailed CSV has forty half-hour rows', () => {
  const rows = buildDetailedCsvDoseLog(result).trim().split('\n');
  assert.equal(rows.length, 41);
  assert.equal(rows.filter((row) => row.includes(',slot,')).length, 40);
});

test('CSV output contains no non-finite numbers', () => {
  const csv = buildCsvDoseLog(result);
  assert.doesNotMatch(csv, /NaN|Infinity/);
});

test('CSV escapes commas and quotes in text fields', () => {
  const changed = {
    ...result,
    defaultEvaluation: {
      ...result.defaultEvaluation,
      slots: result.defaultEvaluation.slots.map((slot, index) => index === 0 ? { ...slot, blockId: 'a,"b"' } : slot)
    }
  };
  const csv = buildDetailedCsvDoseLog(changed);
  assert.match(csv, /"a,""b"""/);
});

test('CSV generation is deterministic', () => {
  assert.equal(buildCsvDoseLog(result), buildCsvDoseLog(result));
});

test('action card and audit bundle contain no runtime web URL', () => {
  const text = buildActionCard(result) + serializeAuditBundle(result, fakeValidation);
  assert.doesNotMatch(text, /https?:\/\//);
});

function csvWithBlockId(value) {
  const changed = {
    ...result,
    defaultEvaluation: {
      ...result.defaultEvaluation,
      slots: result.defaultEvaluation.slots.map((slot, index) =>
        index === 0 ? { ...slot, blockId: value } : slot
      )
    }
  };
  return buildDetailedCsvDoseLog(changed);
}

function firstDefaultRow(csv) {
  return csv.trim().split('\n')[1];
}

test('CSV guard neutralizes equals sign trigger', () => {
  const row = firstDefaultRow(csvWithBlockId('=1+1'));
  assert.ok(row.includes("'=1+1"), 'equals trigger must be prefixed with an apostrophe');
});

test('CSV guard neutralizes plus sign trigger', () => {
  const row = firstDefaultRow(csvWithBlockId('+cmd'));
  assert.ok(row.includes("'+cmd"), 'plus trigger must be prefixed with an apostrophe');
});

test('CSV guard neutralizes minus sign on non-numeric text', () => {
  const row = firstDefaultRow(csvWithBlockId('-cmd'));
  assert.ok(row.includes("'-cmd"), 'minus on non-numeric text must be prefixed with an apostrophe');
});

test('CSV guard neutralizes at sign trigger', () => {
  const row = firstDefaultRow(csvWithBlockId('@summary'));
  assert.ok(row.includes("'@summary"), 'at sign trigger must be prefixed with an apostrophe');
});

test('CSV guard neutralizes tab trigger', () => {
  const row = firstDefaultRow(csvWithBlockId('\t=1+1'));
  assert.ok(row.includes("'\t=1+1"), 'tab trigger must be prefixed with an apostrophe');
});

test('CSV guard neutralizes carriage return trigger', () => {
  const csv = csvWithBlockId('\r=1+1');
  assert.ok(csv.includes("'\r=1+1"), 'carriage return trigger must be prefixed with an apostrophe');
});

test('CSV guard neutralizes newline trigger', () => {
  const csv = csvWithBlockId('\n=1+1');
  assert.ok(csv.includes("'\n=1+1"), 'newline trigger must be prefixed with an apostrophe');
});

test('CSV guard neutralizes triggers after leading spaces', () => {
  const row = firstDefaultRow(csvWithBlockId('   =1+1'));
  assert.ok(row.includes("'   =1+1"), 'trigger after leading spaces must be prefixed with an apostrophe');
});

test('CSV guard neutralizes full-width equals sign', () => {
  const row = firstDefaultRow(csvWithBlockId('\uFF1D1+1'));
  assert.ok(row.includes("'\uFF1D1+1"), 'full-width equals must be prefixed with an apostrophe');
});

test('CSV guard neutralizes full-width plus sign', () => {
  const row = firstDefaultRow(csvWithBlockId('\uFF0B1+1'));
  assert.ok(row.includes("'\uFF0B1+1"), 'full-width plus must be prefixed with an apostrophe');
});

test('CSV guard neutralizes full-width minus sign', () => {
  const row = firstDefaultRow(csvWithBlockId('\uFF0D1+1'));
  assert.ok(row.includes("'\uFF0D1+1"), 'full-width minus must be prefixed with an apostrophe');
});

test('CSV guard neutralizes full-width at sign', () => {
  const row = firstDefaultRow(csvWithBlockId('\uFF20summary'));
  assert.ok(row.includes("'\uFF20summary"), 'full-width at sign must be prefixed with an apostrophe');
});

test('CSV guard preserves negative finite numbers', () => {
  const row = firstDefaultRow(csvWithBlockId(-2.5));
  assert.ok(row.includes(',-2.5,'), 'negative finite number must stay uncorrupted');
  assert.ok(!row.includes("'-2.5"), 'negative finite number must not gain an apostrophe');
});

test('CSV guard preserves zero', () => {
  const row = firstDefaultRow(csvWithBlockId(0));
  assert.ok(row.includes(',0,'), 'zero must stay uncorrupted');
  assert.ok(!row.includes("'0"), 'zero must not gain an apostrophe');
});

test('CSV guard preserves positive integers', () => {
  const row = firstDefaultRow(csvWithBlockId(42));
  assert.ok(row.includes(',42,'), 'positive integer must stay uncorrupted');
});

test('CSV guard preserves decimal numbers', () => {
  const row = firstDefaultRow(csvWithBlockId('3.14'));
  assert.ok(row.includes(',3.14,'), 'decimal number must stay uncorrupted');
});

test('CSV guard preserves negative decimal strings', () => {
  const row = firstDefaultRow(csvWithBlockId('-0.001'));
  assert.ok(row.includes(',-0.001,'), 'negative decimal string must stay uncorrupted');
  assert.ok(!row.includes("'-0.001"), 'negative decimal string must not gain an apostrophe');
});

test('CSV guard preserves numeric strings with leading plus', () => {
  const row = firstDefaultRow(csvWithBlockId('+5'));
  assert.ok(row.includes(',+5,'), 'valid number with leading plus must stay uncorrupted');
});

test('CSV guard prefixes a lone minus sign that is not numeric', () => {
  const row = firstDefaultRow(csvWithBlockId('-'));
  assert.ok(row.includes(",'-,"), 'lone minus sign is not numeric and must be prefixed');
});

test('CSV guard composes with RFC 4180 quoting for commas and quotes', () => {
  const csv = csvWithBlockId('=1,"2"');
  assert.ok(csv.includes("\"'=1,\"\"2\"\"\""), 'guard prefix and RFC 4180 quoting must compose');
});

test('CSV guard leaves ordinary text untouched', () => {
  const row = firstDefaultRow(csvWithBlockId('hello'));
  assert.ok(row.includes(',hello,'), 'ordinary text must pass through unchanged');
});

test('CSV guard leaves empty cells empty', () => {
  const row = firstDefaultRow(csvWithBlockId(''));
  assert.ok(row.includes(',,'), 'empty cell must remain empty with no apostrophe');
});

test('CSV guard leaves null and undefined cells empty', () => {
  const rowNull = firstDefaultRow(csvWithBlockId(null));
  assert.ok(rowNull.includes(',,'), 'null cell must remain empty');
  const rowUndefined = firstDefaultRow(csvWithBlockId(undefined));
  assert.ok(rowUndefined.includes(',,'), 'undefined cell must remain empty');
});

test('buildActionCard accepts null, undefined, and empty object without throwing', () => {
  for (const input of [null, undefined, {}]) {
    assert.doesNotThrow(() => buildActionCard(input), 'input: ' + JSON.stringify(input));
    assert.doesNotThrow(() => buildActionCard(input, 'es'), 'input: ' + JSON.stringify(input));
    const card = buildActionCard(input);
    assert.equal(typeof card, 'string');
    assert.ok(card.length > 0);
  }
});

test('buildCsvDoseLog accepts null, undefined, and empty object without throwing', () => {
  for (const input of [null, undefined, {}]) {
    assert.doesNotThrow(() => buildCsvDoseLog(input), 'input: ' + JSON.stringify(input));
    assert.doesNotThrow(() => buildDetailedCsvDoseLog(input), 'input: ' + JSON.stringify(input));
    const csv = buildCsvDoseLog(input);
    assert.equal(typeof csv, 'string');
    assert.ok(csv.includes('schedule,row_type,time'));
  }
});

test('buildAuditBundle and serializeAuditBundle accept null, undefined, empty, and circular input without throwing', () => {
  const circular = {};
  circular.self = circular;
  for (const input of [null, undefined, {}, circular]) {
    assert.doesNotThrow(() => buildAuditBundle(input), 'input type: ' + typeof input);
    assert.doesNotThrow(() => serializeAuditBundle(input), 'input type: ' + typeof input);
    const json = serializeAuditBundle(input);
    assert.equal(typeof json, 'string');
    assert.doesNotThrow(() => JSON.parse(json));
  }
});
