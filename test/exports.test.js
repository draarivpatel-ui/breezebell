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
