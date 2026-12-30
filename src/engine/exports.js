function fixed(value, places = 2) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 'not finite';
  return numeric.toFixed(places);
}

function evaluationPair(result) {
  const r = result && typeof result === 'object' ? result : {};
  const normalize = (ev) => {
    const e = ev && typeof ev === 'object' ? ev : {};
    return {
      ...e,
      slots: Array.isArray(e.slots) ? e.slots : [],
      scenarioName: typeof e.scenarioName === 'string' ? e.scenarioName : ''
    };
  };
  return {
    before: normalize(r.defaultEvaluation || r.default),
    after: normalize(r.optimizedEvaluation || r.optimized)
  };
}

export function buildActionCard(result, language = 'en') {
  if (result == null || typeof result !== 'object') result = {};
  const { before, after } = evaluationPair(result);
  const spanish = String(language).toLowerCase() === 'es';
  const scenarioName = result.scenario?.name || result.scenarioName || before.scenarioName;
  const reduction = result.reduction && typeof result.reduction === 'object' ? result.reduction : {};
  const filtration = result.optimizedOptions || {};
  if (spanish) {
    return [
      'BreezeBell: Tarjeta de acción para maestros y familias',
      'Escenario sintético: ' + scenarioName,
      'Datos: campus y cohorte completamente sintéticos. No hay registros de niños reales.',
      '',
      'Acción recomendada: ' + result.strategy,
      'PM2.5 exterior: ' + fixed(before.slots[0]?.outdoorPM25) + ' ug/m3 al inicio del día escolar.',
      'Dosis de PM2.5 con el horario actual: ' + fixed(before.pm25DoseUg) + ' ug por estudiante.',
      'Dosis de PM2.5 con el horario BreezeBell: ' + fixed(after.pm25DoseUg) + ' ug por estudiante.',
      'Reducción de PM2.5: ' + fixed(reduction.pm25Ug) + ' ug (' + fixed(reduction.pm25Percent, 1) + '%).',
      'Reducción de ozono: ' + fixed(reduction.ozoneUg) + ' ug (' + fixed(reduction.ozonePercent, 1) + '%).',
      'Filtración del escenario optimizado: ' + (filtration.hvac || 'None') + ', ' + (filtration.portableUnits || 0) + ' unidades portátiles.',
      '',
      'Antes de cambiar una actividad, confirme las condiciones locales y siga el plan de salud de la escuela.',
      'Herramienta educativa de apoyo a decisiones. No es consejo médico.'
    ].join('\n');
  }
  return [
    'BreezeBell Teacher & Parent Action Card',
    'Synthetic scenario: ' + scenarioName,
    'Data: synthetic campus and aggregate cohort only. No real child records.',
    '',
    'Recommended action: ' + result.strategy,
    'Outdoor PM2.5 at the start of the school day: ' + fixed(before.slots[0]?.outdoorPM25) + ' ug/m3.',
    'Default schedule inhaled PM2.5 dose: ' + fixed(before.pm25DoseUg) + ' ug per student.',
    'BreezeBell schedule inhaled PM2.5 dose: ' + fixed(after.pm25DoseUg) + ' ug per student.',
    'PM2.5 dose saved: ' + fixed(reduction.pm25Ug) + ' ug (' + fixed(reduction.pm25Percent, 1) + '%).',
    'Ozone dose saved: ' + fixed(reduction.ozoneUg) + ' ug (' + fixed(reduction.ozonePercent, 1) + '%).',
    'Optimized filtration: ' + (filtration.hvac || 'None') + ', ' + (filtration.portableUnits || 0) + ' portable units.',
    '',
    'Confirm local conditions and follow the school health plan before changing an activity.',
    'Educational decision support only. This is not medical advice.'
  ].join('\n');
}

export const buildTeacherParentActionCard = buildActionCard;
export const actionCard = buildActionCard;

export function buildAuditBundle(result, validation = null) {
  if (result == null || typeof result !== 'object') result = {};
  const { before, after } = evaluationPair(result);
  return {
    app: 'BreezeBell',
    schemaVersion: 1,
    syntheticData: true,
    scenario: {
      id: result.scenarioId,
      name: result.scenario?.name || before.scenarioName,
      description: result.scenario?.description || ''
    },
    defaultOptions: result.defaultOptions,
    optimizedOptions: result.optimizedOptions,
    default: {
      pm25DoseUg: before.pm25DoseUg,
      pm10DoseUg: before.pm10DoseUg,
      ozoneDoseUg: before.ozoneDoseUg,
      totalDoseUg: before.totalDoseUg,
      outdoorMinutes: before.outdoorMinutes,
      filteredIndoorMinutes: before.filteredIndoorMinutes
    },
    optimized: {
      pm25DoseUg: after.pm25DoseUg,
      pm10DoseUg: after.pm10DoseUg,
      ozoneDoseUg: after.ozoneDoseUg,
      totalDoseUg: after.totalDoseUg,
      outdoorMinutes: after.outdoorMinutes,
      filteredIndoorMinutes: after.filteredIndoorMinutes
    },
    reduction: result.reduction,
    defaultSchedule: result.defaultSchedule,
    optimizedSchedule: result.optimizedSchedule,
    mlValidation: validation ? {
      algorithm: validation.algorithm,
      seed: validation.seed,
      trainingCount: validation.trainingCount,
      heldOutCount: validation.heldOutCount,
      metrics: validation.metrics,
      baseline: validation.baseline,
      advantage: validation.advantage,
      calibrationNote: validation.calibrationNote,
      limitations: validation.limitations
    } : null,
    disclaimer: 'Educational decision support with synthetic data only. Not medical advice.'
  };
}

export const buildJSONAuditBundle = buildAuditBundle;
export const auditBundle = buildAuditBundle;

export function serializeAuditBundle(result, validation = null) {
  return JSON.stringify(buildAuditBundle(result, validation), null, 2) + '\n';
}

const CSV_FORMULA_TRIGGER = /^ *[=+\-@\t\r\n\uFF1D\uFF0B\uFF0D\uFF20]/;

function csvCell(value) {
  let text = String(value ?? '');
  const trimmed = text.trim();
  const isNumeric = trimmed !== '' && Number.isFinite(Number(trimmed));
  if (!isNumeric && CSV_FORMULA_TRIGGER.test(text)) {
    text = "'" + text;
  }
  return /[",\n\r]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

function csvRows(rows) {
  return rows.map((row) => row.map(csvCell).join(',')).join('\n') + '\n';
}

function detailedRows(evaluation, scheduleName) {
  return evaluation.slots.map((slot) => [
    scheduleName,
    'slot',
    slot.time,
    slot.blockId,
    slot.zoneLabel || slot.zone,
    slot.activity,
    30,
    fixed(slot.outdoorPM25, 3),
    fixed(slot.indoorPM25, 3),
    fixed(slot.indoorOzonePpb, 3),
    fixed(slot.pm25DoseUg, 6),
    fixed(slot.ozoneDoseUg, 6),
    fixed(slot.pm10DoseUg, 6)
  ]);
}

function hourlyRows(evaluation, scheduleName) {
  const groups = new Map();
  evaluation.slots.forEach((slot) => {
    const hour = Math.floor(slot.minutes / 60);
    if (!groups.has(hour)) groups.set(hour, []);
    groups.get(hour).push(slot);
  });
  return [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([hour, slots]) => {
    const average = (key) => slots.reduce((total, slot) => total + Number(slot[key] || 0), 0) / slots.length;
    const sum = (key) => slots.reduce((total, slot) => total + Number(slot[key] || 0), 0);
    const start = String(hour).padStart(2, '0') + ':00';
    const end = String(hour + 1).padStart(2, '0') + ':00';
    return [
      scheduleName,
      'hour',
      start + '-' + end,
      'aggregate',
      'mixed',
      'mixed',
      60,
      fixed(average('outdoorPM25'), 3),
      fixed(average('indoorPM25'), 3),
      fixed(average('indoorOzonePpb'), 3),
      fixed(sum('pm25DoseUg'), 6),
      fixed(sum('ozoneDoseUg'), 6),
      fixed(sum('pm10DoseUg'), 6)
    ];
  });
}

export function buildCsvDoseLog(result, { hourly = true } = {}) {
  if (result == null || typeof result !== 'object') result = {};
  const { before, after } = evaluationPair(result);
  const header = [
    'schedule',
    'row_type',
    'time',
    'block',
    'zone',
    'activity',
    'interval_minutes',
    'outdoor_pm25_ug_m3',
    'indoor_pm25_ug_m3',
    'indoor_ozone_ppb',
    'pm25_dose_ug',
    'ozone_dose_ug',
    'pm10_dose_ug'
  ];
  const rowBuilder = hourly ? hourlyRows : detailedRows;
  return csvRows([header, ...rowBuilder(before, 'default'), ...rowBuilder(after, 'optimized')]);
}

export const buildCSVDoseLog = buildCsvDoseLog;
export const csvDoseLog = buildCsvDoseLog;

export function buildDetailedCsvDoseLog(result) {
  return buildCsvDoseLog(result, { hourly: false });
}
