import { calculateAQI } from './engine/aqi.js';
import {
  ACTIVITY_TIER_LIST,
  AGE_BAND_LIST,
  filtrationScenario,
  filtrationSensitivityCurve,
  getVentilation,
  massBalanceSteadyState
} from './engine/exposure.js';
import {
  SCENARIOS,
  ZONES,
  ZONE_LIST,
  buildDecisionSummary,
  dayTimeLabel,
  explainSlotDose,
  getDayCurve,
  getScenario,
  minutesToTime,
  recommendationForSample,
  runPreset,
  sampleScenario,
  scheduleBlocks
} from './engine/scheduler.js';
import { ML_CLASSES, getCachedMLValidation } from './engine/ml-model.js';
import { buildActionCard, buildCsvDoseLog, serializeAuditBundle } from './engine/exports.js';

const byId = (id) => document.getElementById(id);
const number = (value, places = 1) => Number.isFinite(Number(value)) ? Number(value).toFixed(places) : 'not finite';
const percent = (value, places = 1) => number(value, places) + '%';
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}[character]));

const state = {
  scenarioId: 'wildfire',
  selectedMinutes: 420,
  selectedZone: 'outdoor-blacktop',
  outdoorPM25: 98,
  ozonePpb: 30,
  pm10: 148,
  hvac: 'MERV-13',
  cleanerType: 'Corsi-Rosenthal',
  portableUnits: 0,
  roomVolumeM3: 240,
  ach: 1.2,
  hvacFlowM3H: 600,
  penetration: 0.8,
  deposition: 0.2,
  ageBand: 'Ages 9-12',
  activity: 'Active Playground',
  filtrationTouched: false,
  actionLanguage: 'en',
  walkthroughStep: 0,
  walkthroughOpen: true,
  theme: 'light'
};

const resultCache = new Map();
let mlValidation = null;

const walkthroughSteps = [
  {
    title: 'Wildfire smoke optimization',
    body: 'Move outdoor blocks into the cleaner afternoon and compare the inhaled dose.',
    scenario: 'wildfire',
    target: 'optimizer'
  },
  {
    title: 'Corsi-Rosenthal classroom filtration math',
    body: 'Add two portable units and inspect CADR, the I/O ratio, and the exact dose saved.',
    scenario: 'wildfire',
    target: 'filtration-lab',
    setup: () => {
      state.hvac = 'MERV-13';
      state.portableUnits = 2;
      state.filtrationTouched = true;
    }
  },
  {
    title: 'Highway ozone schedule shift',
    body: 'Move vigorous sports into the clean morning window before the 15:00 ozone peak.',
    scenario: 'ozone',
    target: 'optimizer'
  },
  {
    title: 'On-device validation evidence',
    body: 'Read held-out accuracy, macro-F1, Brier score, the confusion matrix, and the naive AQI baseline.',
    scenario: 'ozone',
    target: 'ml-panel'
  }
];

function currentCurveSample() {
  return sampleScenario(state.scenarioId, state.selectedMinutes);
}

function currentAQI() {
  const sample = currentCurveSample();
  return calculateAQI({
    pm25: state.outdoorPM25,
    pm10: state.pm10,
    ozonePpb: state.ozonePpb
  });
}

function filtrationOptions() {
  return {
    hvac: state.hvac,
    cleanerType: state.cleanerType,
    portableUnits: state.portableUnits,
    roomVolumeM3: state.roomVolumeM3,
    ach: state.ach,
    hvacFlowM3H: state.hvacFlowM3H,
    penetration: state.penetration,
    deposition: state.deposition
  };
}

function getResult() {
  const options = { ageBand: state.ageBand };
  if (state.filtrationTouched) Object.assign(options, filtrationOptions());
  const key = JSON.stringify({ scenarioId: state.scenarioId, options });
  if (!resultCache.has(key)) {
    if (resultCache.size > 24) resultCache.clear();
    resultCache.set(key, runPreset(state.scenarioId, options));
  }
  return resultCache.get(key);
}

function setText(id, value) {
  const element = byId(id);
  if (element) element.textContent = String(value);
}

function syncControls() {
  const values = {
    'lab-pm25': state.outdoorPM25,
    'lab-ozone': state.ozonePpb,
    'lab-units': state.portableUnits,
    'lab-volume': state.roomVolumeM3,
    'lab-ach': state.ach,
    'lab-flow': state.hvacFlowM3H,
    'lab-penetration': state.penetration,
    'lab-deposition': state.deposition,
    'chart-time': state.selectedMinutes
  };
  Object.entries(values).forEach(([id, value]) => {
    const element = byId(id);
    if (element) element.value = String(value);
  });
  byId('lab-hvac').value = state.hvac;
  byId('lab-cleaner').value = state.cleanerType;
  byId('lab-age').value = state.ageBand;
  byId('lab-activity').value = state.activity;
}

function setScenario(value, renderNow = true) {
  const scenario = getScenario(value);
  state.scenarioId = scenario.id;
  state.selectedMinutes = scenario.id === 'ozone' ? 900 : scenario.id === 'dust' ? 660 : 420;
  const sample = sampleScenario(scenario, state.selectedMinutes);
  state.outdoorPM25 = sample.pm25;
  state.ozonePpb = sample.ozonePpb;
  state.pm10 = sample.pm10;
  state.hvac = scenario.recommendedFiltration.hvac;
  state.portableUnits = scenario.recommendedFiltration.portableUnits;
  state.cleanerType = scenario.recommendedFiltration.cleanerType;
  state.filtrationTouched = false;
  syncControls();
  if (renderNow) render();
}

function renderScenarioButtons() {
  document.querySelectorAll('.scenario-button').forEach((button) => {
    const active = button.dataset.scenario === state.scenarioId;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });
}

function renderStatus() {
  const scenario = getScenario(state.scenarioId);
  const aqi = currentAQI();
  const category = aqi.category;
  const recommendation = recommendationForSample({
    ...currentCurveSample(),
    pm25: state.outdoorPM25,
    ozonePpb: state.ozonePpb,
    aqi
  }, state.activity);
  const badge = byId('aqi-badge');
  badge.textContent = 'AQI ' + aqi.aqi + ' ' + category.shortLabel;
  badge.style.color = category.color;
  badge.style.backgroundColor = category.background;
  badge.style.borderColor = category.color;
  setText('status-title', scenario.name + ' at ' + dayTimeLabel(state.selectedMinutes));
  setText('status-action', recommendation + '. ' + scenario.recommendation);
  setText('status-dominant', aqi.dominantPollutantLabel + ' / AQI ' + aqi.aqi);
  setText('status-who', number(aqi.who.pm25.ratio, 2) + 'x');
  setText('hero-status', category.label + ' / ' + recommendation);
}

function renderKpis() {
  const filtration = filtrationScenario({
    outdoorPM25: state.outdoorPM25,
    ...filtrationOptions(),
    ageBand: state.ageBand,
    activity: state.activity,
    durationMinutes: 60
  });
  const result = getResult();
  setText('kpi-pm25', number(state.outdoorPM25, 1));
  setText('kpi-ozone', number(state.ozonePpb, 0));
  setText('kpi-indoor', number(filtration.filtered.indoorPM25, 1));
  setText('kpi-io', number(filtration.filtered.ioRatio, 2));
  setText('kpi-saved', number(filtration.doseSavedPercent, 1));
  setText('kpi-schedule-saved', number(result.reduction.pm25Percent, 1));
}

function zoneReading(zone) {
  if (!zone.indoor) {
    return {
      pm25: state.outdoorPM25,
      ozonePpb: state.ozonePpb,
      ioRatio: 1,
      cadr: 0
    };
  }
  const gym = zone.id === 'filtered-gym';
  const indoor = massBalanceSteadyState({
    outdoorPM25: state.outdoorPM25,
    ach: state.ach,
    penetration: state.penetration,
    deposition: state.deposition,
    roomVolumeM3: gym ? state.roomVolumeM3 * 2 : state.roomVolumeM3,
    hvacFlowM3H: gym ? state.hvacFlowM3H * 1.5 : state.hvacFlowM3H,
    hvac: state.hvac,
    portableUnits: state.portableUnits,
    cleanerType: state.cleanerType
  });
  return {
    pm25: indoor.indoorPM25,
    ozonePpb: state.ozonePpb * zone.ozoneRatio,
    ioRatio: indoor.ioRatio,
    cadr: indoor.totalCADRM3H
  };
}

function renderMap() {
  const positions = {
    'outdoor-blacktop': { x: 58, y: 64, width: 310, height: 138 },
    'shaded-field': { x: 432, y: 64, width: 310, height: 138 },
    'filtered-gym': { x: 58, y: 252, width: 310, height: 138 },
    'hepa-classroom': { x: 432, y: 252, width: 310, height: 138 }
  };
  const zones = ZONE_LIST.map((zone) => {
    const reading = zoneReading(zone);
    const position = positions[zone.id];
    const selected = state.selectedZone === zone.id;
    const x = position.x;
    const y = position.y;
    return `
      <g class="map-zone${selected ? ' is-selected' : ''}" data-zone="${zone.id}" tabindex="0" role="button" aria-label="Inspect ${escapeHtml(zone.label)}" aria-pressed="${selected}">
        <rect class="zone-shape" x="${x}" y="${y}" width="${position.width}" height="${position.height}" rx="14" fill="var(--surface-alt)" stroke="${zone.color}" stroke-width="3"/>
        <circle cx="${x + 28}" cy="${y + 30}" r="10" fill="${zone.color}" opacity="0.9"/>
        <text x="${x + 48}" y="${y + 36}" font-size="19" font-weight="800" fill="var(--ink)">${escapeHtml(zone.label)}</text>
        <text x="${x + 20}" y="${y + 76}" font-size="16" fill="var(--ink)">PM2.5 ${number(reading.pm25, 1)} ug/m3</text>
        <text x="${x + 20}" y="${y + 103}" font-size="15" fill="var(--muted)">O3 ${number(reading.ozonePpb, 0)} ppb / I-O ${number(reading.ioRatio, 2)}</text>
        <text x="${x + 20}" y="${y + 126}" font-size="13" fill="var(--muted)">${zone.indoor ? 'Filtered indoor zone' : 'Direct outdoor zone'}</text>
      </g>`;
  }).join('');
  byId('campus-map').innerHTML = `
    <rect x="12" y="12" width="776" height="396" rx="20" fill="var(--surface)" stroke="var(--border)" stroke-width="2"/>
    <path d="M390 30v360M30 224h740" stroke="var(--border)" stroke-width="12" opacity="0.65"/>
    <path d="M390 30v360M30 224h740" stroke="var(--surface)" stroke-width="2" stroke-dasharray="8 10"/>
    ${zones}
    <text x="400" y="405" text-anchor="middle" font-size="12" fill="var(--muted)">Synthetic campus geometry / select a zone for details</text>`;
  const zone = ZONES[state.selectedZone] || ZONES['outdoor-blacktop'];
  const reading = zoneReading(zone);
  byId('zone-detail').innerHTML = `
    <h3>${escapeHtml(zone.label)}</h3>
    <p>${escapeHtml(zone.description)}</p>
    <dl>
      <div><dt>PM2.5</dt><dd>${number(reading.pm25, 2)} ug/m3</dd></div>
      <div><dt>Ozone</dt><dd>${number(reading.ozonePpb, 1)} ppb</dd></div>
      <div><dt>I/O ratio</dt><dd>${number(reading.ioRatio, 3)}</dd></div>
      <div><dt>Clean air delivery</dt><dd>${number(reading.cadr, 0)} m3/h</dd></div>
    </dl>`;
}

function chartPath(curve, key, maximum, xFor, yFor) {
  return curve.map((point, index) => {
    const command = index === 0 ? 'M' : 'L';
    return command + number(xFor(point.minutes), 2) + ' ' + number(yFor(point[key], maximum), 2);
  }).join(' ');
}

function renderChart() {
  const curve = getDayCurve(state.scenarioId).map((point) => point.minutes === state.selectedMinutes ? {
    ...point,
    pm25: state.outdoorPM25,
    ozonePpb: state.ozonePpb
  } : point);
  const width = 960;
  const height = 380;
  const margin = { left: 64, right: 62, top: 28, bottom: 82 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const maximumPM = Math.max(10, ...curve.map((point) => point.pm25)) * 1.15;
  const maximumO3 = Math.max(60, ...curve.map((point) => point.ozonePpb)) * 1.15;
  const xFor = (minutes) => margin.left + minutes / 1440 * plotWidth;
  const yPM = (value, maximum = maximumPM) => margin.top + plotHeight - value / maximum * plotHeight;
  const yO3 = (value, maximum = maximumO3) => margin.top + plotHeight - value / maximum * plotHeight;
  const grid = [0, 360, 720, 1080, 1440].map((minutes) => `
    <line x1="${xFor(minutes)}" y1="${margin.top}" x2="${xFor(minutes)}" y2="${margin.top + plotHeight}" stroke="var(--border)" stroke-width="1"/>
    <text x="${xFor(minutes)}" y="${margin.top + plotHeight + 22}" text-anchor="middle" font-size="12" fill="var(--muted)">${minutes === 1440 ? '24:00' : minutesToTime(minutes)}</text>`).join('');
  const horizontal = Array.from({ length: 5 }, (_, index) => {
    const fraction = index / 4;
    const y = margin.top + plotHeight - fraction * plotHeight;
    return `
      <line x1="${margin.left}" y1="${y}" x2="${margin.left + plotWidth}" y2="${y}" stroke="var(--border)" stroke-width="1"/>
      <text x="${margin.left - 10}" y="${y + 4}" text-anchor="end" font-size="11" fill="#b84b19">${number(maximumPM * fraction, 0)}</text>
      <text x="${margin.left + plotWidth + 10}" y="${y + 4}" font-size="11" fill="#6543b8">${number(maximumO3 * fraction, 0)}</text>`;
  }).join('');
  const schoolX = xFor(420);
  const schoolWidth = xFor(1020) - schoolX;
  const result = getResult();
  const blockRects = (schedule, y, label) => schedule.map((slot) => {
    const zone = ZONES[slot.zone] || ZONES['outdoor-blacktop'];
    const x = xFor(slot.minutes);
    const blockWidth = Math.max(2, xFor(slot.minutes + 30) - x - 1);
    return `<rect x="${number(x, 2)}" y="${y}" width="${number(blockWidth, 2)}" height="10" rx="2" fill="${zone.color}" opacity="0.85"><title>${escapeHtml(label)} ${escapeHtml(slot.time)} ${escapeHtml(slot.label)}</title></rect>`;
  }).join('');
  const selectedX = xFor(state.selectedMinutes);
  const selected = curve.find((point) => point.minutes === state.selectedMinutes) || currentCurveSample();
  byId('dual-chart').innerHTML = `
    <rect x="0" y="0" width="${width}" height="${height}" fill="var(--surface)"/>
    <rect x="${schoolX}" y="${margin.top}" width="${schoolWidth}" height="${plotHeight}" fill="var(--teal-soft)" opacity="0.65"/>
    ${grid}
    ${horizontal}
    <text x="${schoolX + 8}" y="${margin.top + 18}" font-size="12" font-weight="700" fill="var(--teal-dark)">School 07:00-17:00</text>
    <text x="${margin.left}" y="16" font-size="12" font-weight="700" fill="#b84b19">PM2.5 ug/m3</text>
    <text x="${margin.left + plotWidth}" y="16" text-anchor="end" font-size="12" font-weight="700" fill="#6543b8">O3 ppb</text>
    <path d="${chartPath(curve, 'pm25', maximumPM, xFor, yPM)}" fill="none" stroke="#b84b19" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="${chartPath(curve, 'ozonePpb', maximumO3, xFor, yO3)}" fill="none" stroke="#6543b8" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
    <line x1="${selectedX}" y1="${margin.top}" x2="${selectedX}" y2="${margin.top + plotHeight}" stroke="var(--ink)" stroke-width="2" stroke-dasharray="5 5"/>
    <circle cx="${selectedX}" cy="${yPM(selected.pm25)}" r="6" fill="#b84b19" stroke="var(--surface)" stroke-width="3"/>
    <circle cx="${selectedX}" cy="${yO3(selected.ozonePpb)}" r="6" fill="#6543b8" stroke="var(--surface)" stroke-width="3"/>
    <text x="${margin.left}" y="${margin.top + plotHeight + 46}" font-size="11" font-weight="700" fill="var(--muted)">Default</text>
    ${blockRects(result.defaultSchedule, margin.top + plotHeight + 36, 'Default')}
    <text x="${margin.left}" y="${margin.top + plotHeight + 66}" font-size="11" font-weight="700" fill="var(--muted)">BreezeBell</text>
    ${blockRects(result.optimizedSchedule, margin.top + plotHeight + 56, 'BreezeBell')}
    <text x="${margin.left + plotWidth}" y="${height - 8}" text-anchor="end" font-size="11" fill="var(--muted)">Synthetic diurnal curves / 30-minute samples</text>`;
  setText('chart-selection', 'Selected time: ' + dayTimeLabel(state.selectedMinutes) + ' / PM2.5 ' + number(state.outdoorPM25, 1) + ' ug/m3 / O3 ' + number(state.ozonePpb, 0) + ' ppb');
}

function renderLab() {
  const filtration = filtrationScenario({
    outdoorPM25: state.outdoorPM25,
    ...filtrationOptions(),
    ageBand: state.ageBand,
    activity: state.activity,
    durationMinutes: 60
  });
  const ventilation = getVentilation(state.ageBand, state.activity);
  const resting = getVentilation(state.ageBand, 'Resting/Reading');
  const vigorous = getVentilation(state.ageBand, 'Vigorous PE/Sports');
  setText('lab-pm25-value', number(state.outdoorPM25, 1) + ' ug/m3');
  setText('lab-ozone-value', number(state.ozonePpb, 0) + ' ppb');
  setText('lab-units-value', String(state.portableUnits));
  setText('lab-volume-value', number(state.roomVolumeM3, 0) + ' m3');
  setText('lab-ach-value', number(state.ach, 1) + ' ACH');
  setText('lab-flow-value', number(state.hvacFlowM3H, 0) + ' m3/h');
  setText('lab-penetration-value', number(state.penetration, 2));
  setText('lab-deposition-value', number(state.deposition, 2) + ' /h');
  setText('lab-indoor', number(filtration.filtered.indoorPM25, 2) + ' ug/m3');
  setText('lab-io', number(filtration.filtered.ioRatio, 3));
  setText('lab-half-life', Number.isFinite(filtration.timeToClear50PercentMinutes) ? number(filtration.timeToClear50PercentMinutes, 1) + ' min' : 'Not finite');
  setText('lab-dose-saved', percent(filtration.doseSavedPercent, 2));
  setText('lab-cadr', number(filtration.filtered.totalCADRM3H, 0) + ' m3/h');
  setText('lab-ventilation', number(ventilation.minuteVentilationLMin, 2) + ' L/min');
  setText('lab-ventilation-kg', number(ventilation.ventilationLMinPerKg, 3) + ' L/min/kg');
  setText('lab-vigorous-ratio', number(vigorous.minuteVentilationLMin / resting.minuteVentilationLMin, 2) + 'x');
}

function renderDecisionCard() {
  const summary = buildDecisionSummary({
    scenarioId: state.scenarioId,
    minutes: state.selectedMinutes,
    ageBand: state.ageBand,
    activity: state.activity,
    zone: state.selectedZone
  });
  const card = byId('decision-card');
  if (!card) return;
  card.dataset.tone = summary.tone;
  setText('decision-verb', summary.actionVerb);
  setText('decision-time', summary.timeLabel + ' / ' + summary.scenarioName);
  setText('decision-reason', summary.reason);
  setText('decision-aqi', String(summary.aqi));
  setText('decision-category', summary.categoryLabel);
  setText('decision-pollutant', summary.dominantPollutantLabel);
  setText('decision-dose', number(summary.pm25DoseUg, 2) + ' ug');
  setText('decision-total-dose', number(summary.totalDoseUg, 2) + ' ug');
  setText('decision-zone', summary.zoneLabel);
  const verb = byId('decision-verb');
  if (verb) {
    verb.style.color = summary.categoryColor;
    verb.style.borderColor = summary.categoryColor;
  }
}

function renderSensitivityChart() {
  const svg = byId('sensitivity-chart');
  if (!svg) return;
  const curve = filtrationSensitivityCurve({
    outdoorPM25: state.outdoorPM25,
    ageBand: state.ageBand,
    activity: state.activity,
    durationMinutes: 60,
    roomVolumeM3: state.roomVolumeM3,
    ach: state.ach,
    penetration: state.penetration,
    deposition: state.deposition,
    hvacFlowM3H: state.hvacFlowM3H,
    cleanerType: state.cleanerType
  });
  const width = 720;
  const height = 260;
  const margin = { left: 56, right: 20, top: 24, bottom: 72 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const maxPercent = Math.max(10, curve.maxDoseSavedPercent * 1.1);
  const groupWidth = plotWidth / curve.hvacTiers.length;
  const barWidth = (groupWidth - 16) / (curve.maxUnits + 1);
  const yFor = (value) => margin.top + plotHeight - (value / maxPercent) * plotHeight;

  const gridLines = [0, 0.25, 0.5, 0.75, 1].map((fraction) => {
    const y = margin.top + plotHeight - fraction * plotHeight;
    const value = Math.round(maxPercent * fraction);
    return `<line x1="${margin.left}" y1="${y}" x2="${margin.left + plotWidth}" y2="${y}" stroke="var(--border)" stroke-width="1"/>
      <text x="${margin.left - 8}" y="${y + 4}" text-anchor="end" font-size="11" fill="var(--muted)">${value}%</text>`;
  }).join('');

  const groups = curve.hvacTiers.map((hvac, groupIndex) => {
    const groupX = margin.left + groupIndex * groupWidth;
    const bars = curve.points
      .filter((point) => point.hvac === hvac)
      .map((point) => {
        const barIndex = point.portableUnits;
        const x = groupX + 8 + barIndex * barWidth;
        const barHeight = (point.doseSavedPercent / maxPercent) * plotHeight;
        const y = margin.top + plotHeight - barHeight;
        const isCurrent = point.hvac === state.hvac && point.portableUnits === state.portableUnits;
        const fill = isCurrent ? 'var(--teal)' : 'var(--teal-soft)';
        const stroke = isCurrent ? 'var(--teal-dark)' : 'var(--teal)';
        return `<rect x="${number(x, 1)}" y="${number(y, 1)}" width="${number(barWidth - 2, 1)}" height="${number(barHeight, 1)}" rx="2" fill="${fill}" stroke="${stroke}" stroke-width="${isCurrent ? 2 : 1}">
          <title>${escapeHtml(hvac)} + ${point.portableUnits} unit(s): ${number(point.doseSavedPercent, 1)}% dose saved, indoor PM2.5 ${number(point.indoorPM25, 1)} ug/m3</title>
        </rect>
        <text x="${number(x + (barWidth - 2) / 2, 1)}" y="${margin.top + plotHeight + 14}" text-anchor="middle" font-size="10" fill="var(--muted)">${point.portableUnits}</text>`;
      }).join('');
    const labelX = groupX + groupWidth / 2;
    return `${bars}
      <text x="${number(labelX, 1)}" y="${margin.top + plotHeight + 34}" text-anchor="middle" font-size="12" font-weight="700" fill="var(--ink)">${escapeHtml(hvac)}</text>
      <text x="${number(labelX, 1)}" y="${margin.top + plotHeight + 50}" text-anchor="middle" font-size="10" fill="var(--muted)">portable units</text>`;
  }).join('');

  svg.innerHTML = `
    <rect x="0" y="0" width="${width}" height="${height}" fill="var(--surface)"/>
    ${gridLines}
    ${groups}
    <text x="${margin.left}" y="14" font-size="12" font-weight="700" fill="var(--teal-dark)">Dose saved (%) vs no filtration</text>`;

  const current = curve.points.find((point) => point.hvac === state.hvac && point.portableUnits === state.portableUnits);
  if (current) {
    setText('sensitivity-caption', 'Current: ' + current.hvac + ' + ' + current.portableUnits + ' unit(s) saves ' + number(current.doseSavedPercent, 1) + '% of inhaled dose (indoor PM2.5 ' + number(current.indoorPM25, 1) + ' ug/m3, CADR ' + number(current.totalCADRM3H, 0) + ' m3/h). Best available: ' + number(curve.maxDoseSavedPercent, 1) + '%.');
  }
}

function renderDoseInspector() {
  const explanation = explainSlotDose({
    scenarioId: state.scenarioId,
    minutes: state.selectedMinutes,
    zone: state.selectedZone,
    ageBand: state.ageBand,
    activity: state.activity,
    hvac: state.hvac,
    portableUnits: state.portableUnits,
    cleanerType: state.cleanerType,
    roomVolumeM3: state.roomVolumeM3,
    hvacFlowM3H: state.hvacFlowM3H,
    ach: state.ach,
    penetration: state.penetration,
    deposition: state.deposition
  });
  setText('inspector-title', explanation.timeLabel + ' at ' + explanation.zoneLabel);
  const stepsHtml = explanation.steps.map((step) => {
    const inputs = Object.entries(step.inputs).map(([key, value]) => {
      const display = typeof value === 'number' ? number(value, 3) : escapeHtml(String(value));
      return '<span class="inspector-kv"><span>' + escapeHtml(key) + '</span><strong>' + display + '</strong></span>';
    }).join('');
    const results = Object.entries(step.result).map(([key, value]) => {
      const display = typeof value === 'number' ? number(value, 4) : escapeHtml(String(value));
      return '<span class="inspector-kv inspector-result"><span>' + escapeHtml(key) + '</span><strong>' + display + '</strong></span>';
    }).join('');
    return `<li class="inspector-step">
      <div class="inspector-step-header">
        <span class="inspector-step-number">Step ${step.step}</span>
        <strong>${escapeHtml(step.label)}</strong>
      </div>
      <code class="inspector-formula">${escapeHtml(step.formula)}</code>
      <div class="inspector-io">
        <div class="inspector-io-group"><span class="inspector-io-label">Inputs</span>${inputs}</div>
        <div class="inspector-io-group"><span class="inspector-io-label">Result</span>${results}</div>
      </div>
      <p class="inspector-note">${escapeHtml(step.note)}</p>
    </li>`;
  }).join('');
  byId('inspector-steps').innerHTML = stepsHtml;
  setText('inspector-total-dose', number(explanation.totalDoseUg, 3) + ' ug');
}

function timeRange(block) {
  return minutesToTime(block.start) + '-' + minutesToTime(block.end);
}

function renderSchedule() {
  const result = getResult();
  const cards = [
    ['PM2.5 dose saved', result.reduction.pm25],
    ['Ozone dose saved', result.reduction.ozone],
    ['PM10 dose saved', result.reduction.pm10],
    ['Combined dose saved', result.reduction.total]
  ];
  byId('reduction-grid').innerHTML = cards.map(([label, values]) => `
    <article class="reduction-card">
      <span>${escapeHtml(label)}</span>
      <strong>${percent(values.percent, 1)}</strong>
      <small>${number(values.savedUg, 2)} ug per student</small>
    </article>`).join('');
  setText('optimizer-strategy', result.strategy);
  const defaultBlocks = scheduleBlocks(result.defaultSchedule);
  const optimizedBlocks = scheduleBlocks(result.optimizedSchedule);
  const rows = defaultBlocks.map((block) => {
    const optimized = optimizedBlocks.find((candidate) => candidate.blockId === block.blockId) || block;
    const defaultZone = ZONES[block.zone] || ZONES['outdoor-blacktop'];
    const optimizedZone = ZONES[optimized.zone] || ZONES['outdoor-blacktop'];
    return `<tr>
      <th scope="row">${escapeHtml(block.label)}</th>
      <td>${timeRange(block)}<br><span class="muted">${escapeHtml(defaultZone.label)}</span></td>
      <td>${timeRange(optimized)}</td>
      <td>${escapeHtml(block.activity)}</td>
      <td>${escapeHtml(optimizedZone.label)}</td>
    </tr>`;
  }).join('');
  byId('schedule-table').querySelector('tbody').innerHTML = rows;
}

function renderML() {
  if (!mlValidation) mlValidation = getCachedMLValidation();
  const metrics = mlValidation.metrics;
  const baseline = mlValidation.baseline;
  const cards = [
    ['Held-out accuracy', percent(metrics.accuracy * 100, 1), '160 unseen synthetic observations'],
    ['Macro-F1', number(metrics.macroF1, 3), 'Mean of four class F1 scores'],
    ['Brier score', number(metrics.brierScore, 4), 'Lower is better for this synthetic task'],
    ['Accuracy advantage', percent(mlValidation.advantage.accuracy * 100, 1), 'Vs naive single-threshold AQI rule']
  ];
  byId('ml-metrics').innerHTML = cards.map(([label, value, note]) => `
    <article class="metric-card"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong><small>${escapeHtml(note)}</small></article>`).join('');
  const table = byId('confusion-table');
  table.querySelector('thead').innerHTML = '<tr><th scope="col">Actual / predicted</th>' + ML_CLASSES.map((classInfo) => '<th scope="col">' + escapeHtml(classInfo.shortLabel) + '</th>').join('') + '</tr>';
  table.querySelector('tbody').innerHTML = metrics.confusionMatrix.map((row, index) => '<tr><th scope="row">' + escapeHtml(ML_CLASSES[index].shortLabel) + '</th>' + row.map((value) => '<td>' + value + '</td>').join('') + '</tr>').join('');
  byId('ml-notes').innerHTML = `
    <h3>Baseline comparison</h3>
    <div class="baseline-row"><span>Naive AQI accuracy</span><strong>${percent(baseline.accuracy * 100, 1)}</strong></div>
    <div class="baseline-row"><span>Naive AQI macro-F1</span><strong>${number(baseline.macroF1, 3)}</strong></div>
    <div class="baseline-row"><span>Model macro-F1 advantage</span><strong>${number(mlValidation.advantage.macroF1, 3)}</strong></div>
    <h3>Calibration and limitations</h3>
    <p>${escapeHtml(mlValidation.calibrationNote)}</p>
    <ul>${mlValidation.limitations.map((item) => '<li>' + escapeHtml(item) + '</li>').join('')}</ul>`;
}

function renderActionCard() {
  const card = buildActionCard(getResult(), state.actionLanguage);
  byId('action-card').textContent = card;
  byId('action-en').setAttribute('aria-pressed', String(state.actionLanguage === 'en'));
  byId('action-es').setAttribute('aria-pressed', String(state.actionLanguage === 'es'));
}

function renderWalkthrough() {
  const banner = byId('walkthrough');
  banner.hidden = !state.walkthroughOpen;
  if (!state.walkthroughOpen) return;
  const step = walkthroughSteps[state.walkthroughStep];
  setText('walkthrough-step', 'Step ' + (state.walkthroughStep + 1) + ' of 4');
  setText('walkthrough-title', step.title);
  setText('walkthrough-body', step.body);
  byId('walkthrough-prev').disabled = state.walkthroughStep === 0;
  byId('walkthrough-next').textContent = state.walkthroughStep === walkthroughSteps.length - 1 ? 'Finish' : 'Next';
}

function render() {
  renderScenarioButtons();
  renderStatus();
  renderDecisionCard();
  renderKpis();
  renderMap();
  renderChart();
  renderDoseInspector();
  renderLab();
  renderSensitivityChart();
  renderSchedule();
  renderML();
  renderActionCard();
  renderWalkthrough();
}

function scrollToTarget(id) {
  const target = byId(id);
  if (!target) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
}

function applyWalkthroughStep() {
  const step = walkthroughSteps[state.walkthroughStep];
  if (step.scenario !== state.scenarioId) setScenario(step.scenario, false);
  if (step.setup) step.setup();
  syncControls();
  render();
  scrollToTarget(step.target);
}

function downloadText(filename, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
  setText('export-status', 'Downloaded ' + filename);
}

async function copyActionCard() {
  const text = byId('action-card').textContent;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const area = document.createElement('textarea');
      area.value = text;
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    setText('export-status', 'Action card copied to the clipboard.');
  } catch {
    setText('export-status', 'Copy was unavailable. Select the card text and copy it manually.');
  }
}

function bindEvents() {
  document.querySelectorAll('[data-scenario]').forEach((button) => {
    button.addEventListener('click', () => setScenario(button.dataset.scenario));
  });
  byId('theme-toggle').addEventListener('click', () => {
    state.theme = state.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = state.theme;
    byId('theme-toggle').textContent = state.theme === 'light' ? 'Dark mode' : 'Light mode';
    byId('theme-toggle').setAttribute('aria-pressed', String(state.theme === 'dark'));
    render();
  });
  byId('lab-form').addEventListener('submit', (event) => event.preventDefault());
  const bindings = [
    ['lab-pm25', 'outdoorPM25', 'number', false],
    ['lab-ozone', 'ozonePpb', 'number', false],
    ['lab-hvac', 'hvac', 'string', true],
    ['lab-cleaner', 'cleanerType', 'string', true],
    ['lab-units', 'portableUnits', 'number', true],
    ['lab-volume', 'roomVolumeM3', 'number', true],
    ['lab-ach', 'ach', 'number', true],
    ['lab-flow', 'hvacFlowM3H', 'number', true],
    ['lab-penetration', 'penetration', 'number', true],
    ['lab-deposition', 'deposition', 'number', true],
    ['lab-age', 'ageBand', 'string', false],
    ['lab-activity', 'activity', 'string', false]
  ];
  bindings.forEach(([id, key, type, filtration]) => {
    byId(id).addEventListener('input', () => {
      state[key] = type === 'number' ? Number(byId(id).value) : byId(id).value;
      if (filtration) state.filtrationTouched = true;
      render();
    });
    byId(id).addEventListener('change', () => {
      state[key] = type === 'number' ? Number(byId(id).value) : byId(id).value;
      if (filtration) state.filtrationTouched = true;
      render();
    });
  });
  byId('chart-time').addEventListener('input', () => {
    state.selectedMinutes = Number(byId('chart-time').value);
    const sample = currentCurveSample();
    state.outdoorPM25 = sample.pm25;
    state.ozonePpb = sample.ozonePpb;
    state.pm10 = sample.pm10;
    syncControls();
    render();
  });
  const map = byId('campus-map');
  map.addEventListener('click', (event) => {
    const zone = event.target.closest('[data-zone]');
    if (!zone) return;
    state.selectedZone = zone.dataset.zone;
    renderMap();
  });
  map.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const zone = event.target.closest('[data-zone]');
    if (!zone) return;
    event.preventDefault();
    state.selectedZone = zone.dataset.zone;
    renderMap();
  });
  byId('start-walkthrough').addEventListener('click', () => {
    state.walkthroughOpen = true;
    state.walkthroughStep = 0;
    applyWalkthroughStep();
  });
  byId('walkthrough-prev').addEventListener('click', () => {
    state.walkthroughStep = Math.max(0, state.walkthroughStep - 1);
    applyWalkthroughStep();
  });
  byId('walkthrough-next').addEventListener('click', () => {
    if (state.walkthroughStep >= walkthroughSteps.length - 1) {
      state.walkthroughOpen = false;
      renderWalkthrough();
      return;
    }
    state.walkthroughStep += 1;
    applyWalkthroughStep();
  });
  byId('walkthrough-close').addEventListener('click', () => {
    state.walkthroughOpen = false;
    renderWalkthrough();
  });
  byId('action-en').addEventListener('click', () => {
    state.actionLanguage = 'en';
    renderActionCard();
  });
  byId('action-es').addEventListener('click', () => {
    state.actionLanguage = 'es';
    renderActionCard();
  });
  byId('export-action').addEventListener('click', () => {
    const language = state.actionLanguage;
    downloadText('breezebell-' + state.scenarioId + '-action-' + language + '.txt', buildActionCard(getResult(), language), 'text/plain;charset=utf-8');
  });
  byId('export-json').addEventListener('click', () => {
    downloadText('breezebell-' + state.scenarioId + '-audit.json', serializeAuditBundle(getResult(), mlValidation || getCachedMLValidation()), 'application/json;charset=utf-8');
  });
  byId('export-csv').addEventListener('click', () => {
    downloadText('breezebell-' + state.scenarioId + '-hourly-dose.csv', buildCsvDoseLog(getResult()), 'text/csv;charset=utf-8');
  });
  byId('copy-action').addEventListener('click', copyActionCard);
  byId('print-action').addEventListener('click', () => window.print());
}

function registerOfflineCache() {
  if (!('serviceWorker' in navigator) || window.location.protocol === 'file:') return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').then(() => {
      setText('offline-status', 'Offline cache registered. This app can reload after the first same-origin visit.');
    }).catch(() => {
      setText('offline-status', 'Offline cache was not registered. The local static files still work without a backend.');
    });
  });
}

syncControls();
bindEvents();
registerOfflineCache();
render();
