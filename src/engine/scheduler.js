import { calculateAQI, ozonePpbToUgM3 } from './aqi.js';
import {
  ACTIVITY_TIERS,
  DEFAULT_HVAC_FLOW_M3H,
  DEFAULT_ROOM_VOLUME_M3,
  calculateInhaledDose,
  getVentilation,
  massBalanceSteadyState
} from './exposure.js';

export const SLOT_MINUTES = 30;
export const DAY_MINUTES = 24 * 60;
export const DAY_SLOT_COUNT = 48;
export const SCHOOL_START_MINUTES = 7 * 60;
export const SCHOOL_END_MINUTES = 17 * 60;
export const SCHOOL_SLOT_COUNT = (SCHOOL_END_MINUTES - SCHOOL_START_MINUTES) / SLOT_MINUTES;

export function minutesToTime(minutes) {
  const normalized = ((Math.round(Number(minutes)) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  const hours = Math.floor(normalized / 60);
  const mins = normalized % 60;
  return String(hours).padStart(2, '0') + ':' + String(mins).padStart(2, '0');
}

export function dayTimeLabel(minutes) {
  const numeric = Number(minutes);
  if (Number.isFinite(numeric) && numeric >= DAY_MINUTES) return '24:00';
  return minutesToTime(numeric);
}

export function timeToMinutes(time) {
  const match = String(time).match(/^(\d{1,2}):(\d{2})$/);
  if (!match) throw new RangeError('Time must use HH:MM format.');
  return Number(match[1]) * 60 + Number(match[2]);
}

export const SCHOOL_SLOTS = Object.freeze(Array.from({ length: SCHOOL_SLOT_COUNT }, (_, index) => {
  const minutes = SCHOOL_START_MINUTES + index * SLOT_MINUTES;
  return Object.freeze({ index, minutes, time: minutesToTime(minutes), durationMinutes: SLOT_MINUTES });
}));

export const DAY_SLOTS = Object.freeze(Array.from({ length: DAY_SLOT_COUNT }, (_, index) => {
  const minutes = index * SLOT_MINUTES;
  return Object.freeze({ index, minutes, time: minutesToTime(minutes), durationMinutes: SLOT_MINUTES });
}));

export const ZONES = Object.freeze({
  'outdoor-blacktop': Object.freeze({
    id: 'outdoor-blacktop',
    label: 'Outdoor Blacktop',
    shortLabel: 'Blacktop',
    indoor: false,
    color: '#d97706',
    description: 'Direct outdoor exposure on the blacktop.'
  }),
  'shaded-field': Object.freeze({
    id: 'shaded-field',
    label: 'Shaded Field',
    shortLabel: 'Field',
    indoor: false,
    color: '#2f855a',
    description: 'Outdoor play with shade but no filtration credit.'
  }),
  'filtered-gym': Object.freeze({
    id: 'filtered-gym',
    label: 'Filtered Gym',
    shortLabel: 'Gym',
    indoor: true,
    color: '#147d73',
    ach: 1,
    penetration: 0.55,
    deposition: 0.25,
    roomVolumeM3: 500,
    hvacFlowM3H: 900,
    ozoneRatio: 0.35,
    description: 'Large indoor gym with HVAC filtration and portable cleaner capacity.'
  }),
  'hepa-classroom': Object.freeze({
    id: 'hepa-classroom',
    label: 'HEPA Classroom',
    shortLabel: 'Classroom',
    indoor: true,
    color: '#3182ce',
    ach: 0.8,
    penetration: 0.5,
    deposition: 0.2,
    roomVolumeM3: DEFAULT_ROOM_VOLUME_M3,
    hvacFlowM3H: DEFAULT_HVAC_FLOW_M3H,
    ozoneRatio: 0.45,
    description: 'Occupied classroom with a filtered-air mass balance.'
  })
});

export const ZONE_LIST = Object.freeze(Object.values(ZONES));

export function normalizeZone(value = 'outdoor-blacktop') {
  const text = String(value);
  return Object.values(ZONES).find((zone) => zone.id === text || zone.label === text) || ZONES['outdoor-blacktop'];
}

function anchors(points) {
  return Object.freeze(points.map(([minutes, value]) => Object.freeze({ minutes, value })));
}

function scenario(id, name, description, curves, recommendation, filtration, color) {
  return Object.freeze({
    id,
    name,
    description,
    synthetic: true,
    recommendation,
    recommendedFiltration: Object.freeze(filtration),
    color,
    curves: Object.freeze({
      pm25: anchors(curves.pm25),
      pm10: anchors(curves.pm10),
      ozone: anchors(curves.ozone),
      temperature: anchors(curves.temperature),
      humidity: anchors(curves.humidity)
    })
  });
}

const commonTemperature = [[0, 14], [360, 15], [420, 16], [480, 18], [600, 21], [720, 24], [840, 27], [900, 28], [1020, 25], [1140, 21], [1260, 18], [1440, 14]];
const commonHumidity = [[0, 78], [360, 76], [420, 72], [480, 68], [600, 60], [720, 52], [840, 45], [900, 43], [1020, 50], [1140, 60], [1260, 70], [1440, 78]];

export const SCENARIOS = Object.freeze([
  scenario(
    'wildfire',
    'Wildfire Smoke Morning',
    'A morning inversion traps fine particle pollution at 98 ug/m3 before the smoke clears by 13:30.',
    {
      pm25: [[0, 72], [360, 98], [420, 98], [480, 94], [540, 82], [600, 66], [660, 48], [720, 32], [780, 18], [810, 15], [840, 12], [900, 10], [960, 9], [1020, 8], [1080, 8], [1140, 9], [1200, 10], [1440, 14]],
      pm10: [[0, 110], [420, 148], [480, 142], [540, 124], [600, 102], [660, 78], [720, 56], [780, 36], [810, 30], [840, 26], [900, 22], [1020, 18], [1200, 20], [1440, 24]],
      ozone: [[0, 22], [420, 30], [480, 34], [540, 40], [600, 46], [660, 50], [720, 54], [780, 56], [840, 52], [900, 48], [1020, 42], [1200, 36], [1440, 24]],
      temperature: commonTemperature,
      humidity: commonHumidity
    },
    'Move recess and PE to the cleaner afternoon. Use the MERV-13 filtered gym during the smoke peak.',
    { hvac: 'MERV-13', portableUnits: 0, cleanerType: 'Corsi-Rosenthal' },
    '#b84b19'
  ),
  scenario(
    'ozone',
    'Urban Highway Ozone Afternoon',
    'A clean morning gives way to photochemical ozone, peaking at 88 ppb at 15:00 near a synthetic highway corridor.',
    {
      pm25: [[0, 7], [420, 8], [480, 8], [540, 9], [600, 10], [660, 12], [720, 14], [780, 16], [840, 18], [900, 20], [960, 17], [1020, 14], [1080, 12], [1200, 10], [1440, 8]],
      pm10: [[0, 16], [420, 20], [480, 20], [540, 22], [600, 24], [660, 26], [720, 28], [780, 30], [840, 32], [900, 34], [960, 30], [1020, 26], [1200, 22], [1440, 18]],
      ozone: [[0, 26], [420, 34], [480, 34], [540, 38], [600, 44], [660, 52], [720, 62], [780, 72], [840, 82], [900, 88], [960, 76], [1020, 64], [1080, 56], [1200, 44], [1440, 30]],
      temperature: commonTemperature,
      humidity: commonHumidity
    },
    'Shift vigorous sports to the clean 08:30 to 10:00 window before the afternoon ozone peak.',
    { hvac: 'None', portableUnits: 0, cleanerType: 'Corsi-Rosenthal' },
    '#6543b8'
  ),
  scenario(
    'dust',
    'Arid Wind-Dust Recess Alert',
    'A synthetic dust front raises PM10 to 265 ug/m3 from 11:00 through 13:30 while fine particles also rise.',
    {
      pm25: [[0, 18], [420, 24], [480, 28], [540, 32], [600, 38], [660, 46], [720, 52], [780, 48], [810, 44], [840, 40], [900, 34], [960, 28], [1020, 24], [1200, 20], [1440, 16]],
      pm10: [[0, 45], [420, 60], [480, 75], [540, 95], [600, 140], [660, 265], [720, 265], [780, 265], [810, 220], [840, 160], [900, 110], [960, 80], [1020, 65], [1200, 50], [1440, 40]],
      ozone: [[0, 30], [420, 36], [480, 40], [540, 44], [600, 48], [660, 52], [720, 56], [780, 54], [840, 50], [900, 46], [1020, 40], [1200, 34], [1440, 28]],
      temperature: [[0, 18], [420, 20], [480, 23], [600, 28], [720, 33], [840, 36], [900, 37], [1020, 33], [1140, 27], [1260, 22], [1440, 18]],
      humidity: [[0, 42], [420, 38], [480, 34], [600, 28], [720, 22], [840, 18], [900, 17], [1020, 22], [1140, 30], [1260, 36], [1440, 42]]
    },
    'Split recess around the dust front and run two Corsi-Rosenthal boxes in occupied indoor rooms.',
    { hvac: 'MERV-13', portableUnits: 2, cleanerType: 'Corsi-Rosenthal' },
    '#8f5200'
  ),
  scenario(
    'clean',
    'Crisp Clean Air Baseline',
    'A synthetic clean-air day holds PM2.5 at 5.4 ug/m3 and ozone at 28 ppb, confirming safe outdoor play.',
    {
      pm25: [[0, 5.4], [1440, 5.4]],
      pm10: [[0, 12], [1440, 12]],
      ozone: [[0, 28], [1440, 28]],
      temperature: commonTemperature,
      humidity: commonHumidity
    },
    'Keep outdoor play. This clean-air baseline supports Go Full Outdoor without an unnecessary restriction.',
    { hvac: 'None', portableUnits: 0, cleanerType: 'Corsi-Rosenthal' },
    '#147d73'
  )
]);

export const SCENARIO_MAP = Object.freeze(Object.fromEntries(SCENARIOS.map((item) => [item.id, item])));

export function getScenario(value = 'wildfire') {
  if (value && typeof value === 'object' && value.id) return SCENARIO_MAP[value.id] || value;
  if (typeof value === 'number') return SCENARIOS[value] || SCENARIOS[0];
  const text = String(value).toLowerCase();
  const aliases = {
    wildfire: 'wildfire',
    'wildfire-smoke': 'wildfire',
    smoke: 'wildfire',
    ozone: 'ozone',
    highway: 'ozone',
    'urban-highway': 'ozone',
    dust: 'dust',
    arid: 'dust',
    'wind-dust': 'dust',
    clean: 'clean',
    baseline: 'clean',
    crisp: 'clean'
  };
  const id = aliases[text] || text;
  return SCENARIO_MAP[id] || SCENARIOS.find((item) => item.name.toLowerCase() === text) || SCENARIOS[0];
}

function interpolate(points, minutes) {
  if (minutes <= points[0].minutes) return points[0].value;
  const last = points[points.length - 1];
  if (minutes >= last.minutes) return last.value;
  for (let index = 1; index < points.length; index += 1) {
    const right = points[index];
    if (minutes <= right.minutes) {
      const left = points[index - 1];
      const fraction = (minutes - left.minutes) / (right.minutes - left.minutes);
      return left.value + (right.value - left.value) * fraction;
    }
  }
  return last.value;
}

function round(value, places = 3) {
  const factor = 10 ** places;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function sampleScenario(value = 'wildfire', minutes = SCHOOL_START_MINUTES) {
  const item = getScenario(value);
  const time = Math.max(0, Math.min(DAY_MINUTES, Number(minutes) || 0));
  const pm25 = round(interpolate(item.curves.pm25, time));
  const pm10 = round(interpolate(item.curves.pm10, time));
  const ozonePpb = round(interpolate(item.curves.ozone, time));
  const temperatureC = round(interpolate(item.curves.temperature, time));
  const humidity = round(interpolate(item.curves.humidity, time));
  return {
    minutes: time,
    time: minutesToTime(time),
    pm25,
    pm10,
    ozonePpb,
    temperatureC,
    humidity,
    aqi: calculateAQI({ pm25, pm10, ozonePpb })
  };
}

export function getDayCurve(value = 'wildfire') {
  return DAY_SLOTS.map((slot) => ({ ...slot, ...sampleScenario(value, slot.minutes) }));
}

export const getScenarioCurve = getDayCurve;

const DEFAULT_BLOCK_BLUEPRINT = Object.freeze([
  { blockId: 'arrival', label: 'Arrival and classroom', start: 420, end: 480, activity: 'Resting/Reading', zone: 'hepa-classroom' },
  { blockId: 'morning-recess', label: 'Morning recess', start: 480, end: 510, activity: 'Walking/Light Recess', zone: 'outdoor-blacktop' },
  { blockId: 'morning-class', label: 'Morning class', start: 510, end: 600, activity: 'Resting/Reading', zone: 'hepa-classroom' },
  { blockId: 'recess', label: 'Recess', start: 600, end: 630, activity: 'Active Playground', zone: 'shaded-field' },
  { blockId: 'midday-class', label: 'Midday class', start: 630, end: 720, activity: 'Resting/Reading', zone: 'hepa-classroom' },
  { blockId: 'lunch', label: 'Lunch', start: 720, end: 750, activity: 'Walking/Light Recess', zone: 'hepa-classroom' },
  { blockId: 'lunch-recess', label: 'Lunch recess', start: 750, end: 780, activity: 'Active Playground', zone: 'outdoor-blacktop' },
  { blockId: 'afternoon-class', label: 'Afternoon class', start: 780, end: 840, activity: 'Resting/Reading', zone: 'hepa-classroom' },
  { blockId: 'pe', label: 'PE and sports', start: 840, end: 900, activity: 'Vigorous PE/Sports', zone: 'outdoor-blacktop' },
  { blockId: 'afternoon-recess', label: 'Afternoon recess', start: 900, end: 930, activity: 'Active Playground', zone: 'shaded-field' },
  { blockId: 'dismissal', label: 'Dismissal and clubs', start: 930, end: 1020, activity: 'Walking/Light Recess', zone: 'hepa-classroom' }
]);

export function buildDefaultSchedule() {
  const slots = [];
  DEFAULT_BLOCK_BLUEPRINT.forEach((block) => {
    for (let minutes = block.start; minutes < block.end; minutes += SLOT_MINUTES) {
      slots.push({
        blockId: block.blockId,
        label: block.label,
        activity: block.activity,
        zone: block.zone,
        minutes,
        start: minutes,
        end: minutes + SLOT_MINUTES,
        time: minutesToTime(minutes),
        durationMinutes: SLOT_MINUTES
      });
    }
  });
  return slots;
}

export const DEFAULT_BELL_SCHEDULE = Object.freeze(buildDefaultSchedule().map((slot) => Object.freeze({ ...slot })));

export function cloneSchedule(schedule = DEFAULT_BELL_SCHEDULE) {
  return schedule.map((slot) => ({ ...slot }));
}

export function scheduleBlocks(schedule = DEFAULT_BELL_SCHEDULE) {
  const blocks = [];
  schedule.forEach((slot) => {
    const previous = blocks[blocks.length - 1];
    if (previous && previous.blockId === slot.blockId) {
      previous.end = slot.end;
      previous.slots.push(slot);
    } else {
      blocks.push({
        blockId: slot.blockId,
        label: slot.label,
        activity: slot.activity,
        zone: slot.zone,
        start: slot.start,
        end: slot.end,
        slots: [slot]
      });
    }
  });
  return blocks;
}

function retimeBlocks(blocks) {
  let cursor = SCHOOL_START_MINUTES;
  return blocks.flatMap((block) => {
    const duration = block.slots.length * SLOT_MINUTES;
    const start = cursor;
    cursor += duration;
    return block.slots.map((slot, index) => ({
      ...slot,
      minutes: start + index * SLOT_MINUTES,
      start: start + index * SLOT_MINUTES,
      end: start + (index + 1) * SLOT_MINUTES,
      time: minutesToTime(start + index * SLOT_MINUTES)
    }));
  });
}

export function reorderBlock(schedule, blockId, targetIndex) {
  const blocks = scheduleBlocks(schedule);
  const sourceIndex = blocks.findIndex((block) => block.blockId === blockId);
  if (sourceIndex < 0) return cloneSchedule(schedule);
  const [source] = blocks.splice(sourceIndex, 1);
  const index = Math.max(0, Math.min(blocks.length, Number(targetIndex) || 0));
  blocks.splice(index, 0, source);
  return retimeBlocks(blocks);
}

export function withBlockZone(schedule, blockId, zone) {
  return schedule.map((slot) => slot.blockId === blockId ? { ...slot, zone: normalizeZone(zone).id } : { ...slot });
}

function zoneOptions(zone, options) {
  if (!zone.indoor) return {};
  return {
    ach: options.ach ?? zone.ach,
    penetration: options.penetration ?? zone.penetration,
    deposition: options.deposition ?? zone.deposition,
    roomVolumeM3: options.roomVolumeM3 ?? zone.roomVolumeM3,
    hvacFlowM3H: options.hvacFlowM3H ?? zone.hvacFlowM3H,
    hvac: options.hvac ?? 'None',
    portableUnits: options.portableUnits ?? 0,
    cleanerType: options.cleanerType ?? 'Corsi-Rosenthal'
  };
}

function safeNumber(value, fallback = 0) {
  return Number.isFinite(Number(value)) ? Number(value) : fallback;
}

export function evaluateSchedule({
  scenarioId = 'wildfire',
  schedule = DEFAULT_BELL_SCHEDULE,
  ageBand = 'Ages 9-12',
  hvac = 'None',
  portableUnits = 0,
  cleanerType = 'Corsi-Rosenthal',
  roomVolumeM3 = undefined,
  hvacFlowM3H = undefined,
  ach = undefined,
  penetration = undefined,
  deposition = undefined,
  activityOverride = undefined
} = {}) {
  const item = getScenario(scenarioId);
  const options = { ageBand, hvac, portableUnits, cleanerType, roomVolumeM3, hvacFlowM3H, ach, penetration, deposition };
  const slots = schedule.map((slot) => {
    const curve = sampleScenario(item, slot.minutes);
    const zone = normalizeZone(slot.zone);
    const indoor = zone.indoor ? massBalanceSteadyState({
      outdoorPM25: curve.pm25,
      ...zoneOptions(zone, options)
    }) : null;
    const ioRatio = indoor ? indoor.ioRatio : 1;
    const pm25Concentration = indoor ? indoor.indoorPM25 : curve.pm25;
    const pm10Concentration = indoor ? curve.pm10 * ioRatio : curve.pm10;
    const ozoneConcentrationPpb = indoor ? curve.ozonePpb * zone.ozoneRatio : curve.ozonePpb;
    const activity = activityOverride || slot.activity;
    const ventilation = getVentilation(ageBand, activity);
    const durationMinutes = slot.durationMinutes || SLOT_MINUTES;
    const pm25Dose = calculateInhaledDose(pm25Concentration, ventilation.minuteVentilationLMin, durationMinutes, ventilation.weightKg);
    const pm10Dose = calculateInhaledDose(pm10Concentration, ventilation.minuteVentilationLMin, durationMinutes, ventilation.weightKg);
    const ozoneDose = calculateInhaledDose(ozonePpbToUgM3(ozoneConcentrationPpb, curve.temperatureC), ventilation.minuteVentilationLMin, durationMinutes, ventilation.weightKg);
    return {
      ...slot,
      zone: zone.id,
      zoneLabel: zone.label,
      activity,
      curve,
      outdoorPM25: curve.pm25,
      outdoorPM10: curve.pm10,
      outdoorOzonePpb: curve.ozonePpb,
      indoorPM25: pm25Concentration,
      indoorPM10: pm10Concentration,
      indoorOzonePpb: ozoneConcentrationPpb,
      ioRatio,
      ventilation,
      pm25DoseUg: pm25Dose.doseUg,
      pm10DoseUg: pm10Dose.doseUg,
      ozoneDoseUg: ozoneDose.doseUg,
      pm25DoseUgPerKg: pm25Dose.doseUgPerKg,
      ozoneDoseUgPerKg: ozoneDose.doseUgPerKg,
      totalDoseUg: pm25Dose.doseUg + pm10Dose.doseUg + ozoneDose.doseUg,
      aqi: calculateAQI({ pm25: pm25Concentration, pm10: pm10Concentration, ozonePpb: ozoneConcentrationPpb })
    };
  });
  const sum = (key) => slots.reduce((total, slot) => total + safeNumber(slot[key]), 0);
  const pm25DoseUg = sum('pm25DoseUg');
  const pm10DoseUg = sum('pm10DoseUg');
  const ozoneDoseUg = sum('ozoneDoseUg');
  const weightKg = getVentilation(ageBand, 'Resting/Reading').weightKg;
  return {
    scenarioId: item.id,
    scenarioName: item.name,
    ageBand,
    options: { ...options },
    slots,
    pm25DoseUg,
    pm10DoseUg,
    ozoneDoseUg,
    totalDoseUg: pm25DoseUg + pm10DoseUg + ozoneDoseUg,
    pm25DoseUgPerKg: pm25DoseUg / weightKg,
    pm10DoseUgPerKg: pm10DoseUg / weightKg,
    ozoneDoseUgPerKg: ozoneDoseUg / weightKg,
    totalDoseUgPerKg: (pm25DoseUg + pm10DoseUg + ozoneDoseUg) / weightKg,
    outdoorMinutes: slots.filter((slot) => !normalizeZone(slot.zone).indoor).length * SLOT_MINUTES,
    filteredIndoorMinutes: slots.filter((slot) => normalizeZone(slot.zone).indoor).length * SLOT_MINUTES,
    highExposureMinutes: slots.filter((slot) => slot.aqi.aqi > 100).length * SLOT_MINUTES
  };
}

function reduction(defaultEvaluation, optimizedEvaluation) {
  const make = (key) => {
    const before = defaultEvaluation[key];
    const after = optimizedEvaluation[key];
    const saved = before - after;
    return {
      before,
      after,
      saved,
      savedUg: saved,
      percent: before > 0 ? saved / before * 100 : 0,
      reductionPercent: before > 0 ? saved / before * 100 : 0
    };
  };
  return {
    pm25: make('pm25DoseUg'),
    pm10: make('pm10DoseUg'),
    ozone: make('ozoneDoseUg'),
    total: make('totalDoseUg'),
    pm25Ug: defaultEvaluation.pm25DoseUg - optimizedEvaluation.pm25DoseUg,
    pm25Percent: defaultEvaluation.pm25DoseUg > 0 ? (defaultEvaluation.pm25DoseUg - optimizedEvaluation.pm25DoseUg) / defaultEvaluation.pm25DoseUg * 100 : 0,
    ozoneUg: defaultEvaluation.ozoneDoseUg - optimizedEvaluation.ozoneDoseUg,
    ozonePercent: defaultEvaluation.ozoneDoseUg > 0 ? (defaultEvaluation.ozoneDoseUg - optimizedEvaluation.ozoneDoseUg) / defaultEvaluation.ozoneDoseUg * 100 : 0,
    pm10Ug: defaultEvaluation.pm10DoseUg - optimizedEvaluation.pm10DoseUg,
    pm10Percent: defaultEvaluation.pm10DoseUg > 0 ? (defaultEvaluation.pm10DoseUg - optimizedEvaluation.pm10DoseUg) / defaultEvaluation.pm10DoseUg * 100 : 0,
    totalUg: defaultEvaluation.totalDoseUg - optimizedEvaluation.totalDoseUg,
    totalPercent: defaultEvaluation.totalDoseUg > 0 ? (defaultEvaluation.totalDoseUg - optimizedEvaluation.totalDoseUg) / defaultEvaluation.totalDoseUg * 100 : 0
  };
}

function timingPenalty(item, slot) {
  const zone = normalizeZone(slot.zone);
  if (zone.indoor) return 0;
  const vigorous = slot.activity === 'Vigorous PE/Sports';
  if (item.id === 'wildfire') {
    if (slot.minutes < 780) return vigorous ? 180 : 65;
    if (slot.minutes >= 810) return -12;
  }
  if (item.id === 'ozone') {
    if (slot.minutes >= 840) return vigorous ? 220 : 70;
    if (slot.minutes >= 510 && slot.minutes < 600) return vigorous ? -30 : -8;
  }
  if (item.id === 'dust' && slot.minutes >= 660 && slot.minutes <= 810) return vigorous ? 240 : 100;
  return 0;
}

function scheduleScore(evaluation, item, originalSchedule) {
  const doseScore = evaluation.pm25DoseUg + evaluation.ozoneDoseUg * 0.35 + evaluation.pm10DoseUg * 0.12;
  let penalty = 0;
  evaluation.slots.forEach((slot, index) => {
    penalty += timingPenalty(item, slot);
    const original = originalSchedule[index];
    if (original && original.blockId !== slot.blockId) penalty += 0.35;
    if (original && !normalizeZone(original.zone).indoor && normalizeZone(slot.zone).indoor) {
      const outdoorSafe = slot.curve.pm25 <= 9 && slot.curve.ozonePpb <= 54 && slot.curve.pm10 <= 54;
      if (outdoorSafe) penalty += 100;
    }
  });
  return doseScore + penalty;
}

function candidateSchedules(schedule, item) {
  const candidates = [];
  const blocks = scheduleBlocks(schedule);
  blocks.forEach((block) => {
    const zone = normalizeZone(block.zone);
    if (zone.indoor) return;
    for (let index = 0; index <= blocks.length - 1; index += 1) {
      if (index !== blocks.indexOf(block)) candidates.push(reorderBlock(schedule, block.blockId, index));
    }
    const severe = block.slots.some((slot) => {
      const curve = sampleScenario(item, slot.minutes);
      return curve.pm25 >= 55.5 || curve.ozonePpb >= 86 || curve.pm10 >= 255;
    });
    if (severe || item.id === 'dust' || item.id === 'wildfire') {
      candidates.push(withBlockZone(schedule, block.blockId, 'filtered-gym'));
      candidates.push(withBlockZone(schedule, block.blockId, 'hepa-classroom'));
    }
  });
  return candidates;
}

export function optimizeSchedule({
  scenarioId = 'wildfire',
  schedule = DEFAULT_BELL_SCHEDULE,
  ageBand = 'Ages 9-12',
  hvac = undefined,
  portableUnits = undefined,
  cleanerType = 'Corsi-Rosenthal',
  roomVolumeM3 = undefined,
  hvacFlowM3H = undefined,
  ach = undefined,
  penetration = undefined,
  deposition = undefined,
  maxPasses = 3
} = {}) {
  const item = getScenario(scenarioId);
  const customFiltration = hvac !== undefined || portableUnits !== undefined;
  const baseOptions = {
    scenarioId: item.id,
    ageBand,
    hvac: hvac ?? 'None',
    portableUnits: portableUnits ?? 0,
    cleanerType,
    roomVolumeM3,
    hvacFlowM3H,
    ach,
    penetration,
    deposition
  };
  const optimizedOptions = customFiltration ? { ...baseOptions } : {
    ...baseOptions,
    hvac: item.recommendedFiltration.hvac,
    portableUnits: item.recommendedFiltration.portableUnits,
    cleanerType: item.recommendedFiltration.cleanerType
  };
  const original = cloneSchedule(schedule);
  const defaultEvaluation = evaluateSchedule({ ...baseOptions, schedule: original });
  let bestSchedule = cloneSchedule(original);
  let bestEvaluation = evaluateSchedule({ ...optimizedOptions, schedule: bestSchedule });
  let bestScore = scheduleScore(bestEvaluation, item, original);
  const passes = item.id === 'clean' ? 0 : Math.max(0, Math.min(5, Math.floor(Number(maxPasses) || 0)));
  for (let pass = 0; pass < passes; pass += 1) {
    let passBest = null;
    let passEvaluation = null;
    let passScore = bestScore;
    candidateSchedules(bestSchedule, item).forEach((candidate) => {
      const evaluation = evaluateSchedule({ ...optimizedOptions, schedule: candidate });
      const score = scheduleScore(evaluation, item, original);
      if (score < passScore - 1e-7) {
        passBest = candidate;
        passEvaluation = evaluation;
        passScore = score;
      }
    });
    if (!passBest) break;
    bestSchedule = passBest;
    bestEvaluation = passEvaluation;
    bestScore = passScore;
  }
  const optimizedEvaluation = evaluateSchedule({ ...optimizedOptions, schedule: bestSchedule });
  const changes = bestSchedule.filter((slot, index) => slot.blockId !== original[index].blockId || slot.zone !== original[index].zone).length;
  return {
    scenario: item,
    scenarioId: item.id,
    defaultSchedule: original,
    optimizedSchedule: bestSchedule,
    defaultEvaluation,
    optimizedEvaluation,
    default: defaultEvaluation,
    optimized: optimizedEvaluation,
    reduction: reduction(defaultEvaluation, optimizedEvaluation),
    defaultOptions: baseOptions,
    optimizedOptions,
    changedSlots: changes,
    strategy: item.recommendation,
    recommendations: [item.recommendation],
    synthetic: true
  };
}

export function runPreset(scenarioId = 'wildfire', options = {}) {
  return optimizeSchedule({ ...options, scenarioId });
}

export const compareSchedules = runPreset;
export const evaluatePreset = runPreset;

export function recommendationForSample(sample, activity = 'Active Playground') {
  const tier = Object.values(ACTIVITY_TIERS).find((item) => item.label === activity) || ACTIVITY_TIERS['Active Playground'];
  const aqi = sample.aqi?.aqi ?? calculateAQI(sample).aqi;
  if (aqi >= 151 || (aqi >= 101 && tier.id === 'vigorous')) return 'Indoor + Asthma Action Alert';
  if (aqi >= 101) return 'Move to Filtered Indoor';
  if (aqi >= 51 || (tier.id === 'vigorous' && aqi >= 51)) return 'Shorten & Reduce Intensity';
  return 'Go Full Outdoor';
}

const DECISION_ACTION_META = Object.freeze({
  'Go Full Outdoor': Object.freeze({ verb: 'GO OUTDOORS', tone: 'safe', urgency: 'none' }),
  'Shorten & Reduce Intensity': Object.freeze({ verb: 'SHORTEN ACTIVITY', tone: 'caution', urgency: 'low' }),
  'Move to Filtered Indoor': Object.freeze({ verb: 'MOVE INDOORS', tone: 'warning', urgency: 'medium' }),
  'Indoor + Asthma Action Alert': Object.freeze({ verb: 'ACTION ALERT', tone: 'danger', urgency: 'high' })
});

export function buildDecisionSummary(options = {}) {
  if (options == null || typeof options !== 'object') options = {};
  const {
    scenarioId = 'wildfire',
    minutes = SCHOOL_START_MINUTES,
    ageBand = 'Ages 9-12',
    activity = 'Active Playground',
    zone = 'outdoor-blacktop'
  } = options;
  const item = getScenario(scenarioId);
  const time = Math.max(0, Math.min(DAY_MINUTES, Number(minutes) || 0));
  const sample = sampleScenario(item, time);
  const aqi = calculateAQI({ pm25: sample.pm25, pm10: sample.pm10, ozonePpb: sample.ozonePpb });
  const recommendation = recommendationForSample({ ...sample, aqi }, activity);
  const meta = DECISION_ACTION_META[recommendation] || DECISION_ACTION_META['Go Full Outdoor'];
  const ventilation = getVentilation(ageBand, activity);
  const zoneObj = normalizeZone(zone);
  let effectivePM25 = sample.pm25;
  let effectiveOzonePpb = sample.ozonePpb;
  if (zoneObj.indoor) {
    const indoor = massBalanceSteadyState({
      outdoorPM25: sample.pm25,
      ach: zoneObj.ach,
      penetration: zoneObj.penetration,
      deposition: zoneObj.deposition,
      roomVolumeM3: zoneObj.roomVolumeM3,
      hvacFlowM3H: zoneObj.hvacFlowM3H,
      hvac: 'MERV-13',
      portableUnits: 0
    });
    effectivePM25 = indoor.indoorPM25;
    effectiveOzonePpb = sample.ozonePpb * (zoneObj.ozoneRatio ?? 1);
  }
  const dose = calculateInhaledDose(effectivePM25, ventilation.minuteVentilationLMin, SLOT_MINUTES, ventilation.weightKg);
  const ozoneDose = calculateInhaledDose(
    ozonePpbToUgM3(effectiveOzonePpb, sample.temperatureC),
    ventilation.minuteVentilationLMin,
    SLOT_MINUTES,
    ventilation.weightKg
  );
  const reasonParts = [];
  reasonParts.push(aqi.dominantPollutantLabel + ' is ' + aqi.category.label.toLowerCase() + ' (AQI ' + aqi.aqi + ')');
  if (aqi.who.pm25.ratio > 1) reasonParts.push('PM2.5 is ' + (Math.round(aqi.who.pm25.ratio * 100) / 100) + 'x the WHO 24-hour guideline');
  if (zoneObj.indoor) reasonParts.push('filtered indoor air reduces PM2.5 to ' + (Math.round(effectivePM25 * 10) / 10) + ' ug/m3');
  return {
    scenarioId: item.id,
    scenarioName: item.name,
    minutes: time,
    timeLabel: dayTimeLabel(time),
    ageBand: ventilation.ageBand,
    activity: ventilation.activity,
    zone: zoneObj.id,
    zoneLabel: zoneObj.label,
    action: recommendation,
    actionVerb: meta.verb,
    tone: meta.tone,
    urgency: meta.urgency,
    aqi: aqi.aqi,
    categoryLabel: aqi.category.label,
    categoryColor: aqi.category.color,
    categoryBackground: aqi.category.background,
    dominantPollutant: aqi.dominantPollutant,
    dominantPollutantLabel: aqi.dominantPollutantLabel,
    outdoorPM25: sample.pm25,
    outdoorOzonePpb: sample.ozonePpb,
    effectivePM25,
    effectiveOzonePpb,
    pm25DoseUg: dose.doseUg,
    pm25DoseUgPerKg: dose.doseUgPerKg,
    ozoneDoseUg: ozoneDose.doseUg,
    totalDoseUg: dose.doseUg + ozoneDose.doseUg,
    ventilationLMin: ventilation.minuteVentilationLMin,
    reason: reasonParts.join('. ') + '.',
    synthetic: true
  };
}

export function explainSlotDose(options = {}) {
  if (options == null || typeof options !== 'object') options = {};
  const {
    scenarioId = 'wildfire',
    minutes = SCHOOL_START_MINUTES,
    zone = 'outdoor-blacktop',
    ageBand = 'Ages 9-12',
    activity = 'Active Playground',
    hvac = 'MERV-13',
    portableUnits = 0,
    cleanerType = 'Corsi-Rosenthal',
    roomVolumeM3 = undefined,
    hvacFlowM3H = undefined,
    ach = undefined,
    penetration = undefined,
    deposition = undefined
  } = options;
  const item = getScenario(scenarioId);
  const time = Math.max(0, Math.min(DAY_MINUTES, Number(minutes) || 0));
  const sample = sampleScenario(item, time);
  const zoneObj = normalizeZone(zone);
  const ventilation = getVentilation(ageBand, activity);
  const durationMinutes = SLOT_MINUTES;
  const steps = [];

  steps.push({
    step: 1,
    label: 'Outdoor concentration at ' + dayTimeLabel(time),
    formula: 'C_out = curve(' + dayTimeLabel(time) + ')',
    inputs: { pm25UgM3: sample.pm25, pm10UgM3: sample.pm10, ozonePpb: sample.ozonePpb, temperatureC: sample.temperatureC },
    result: { pm25UgM3: sample.pm25, ozonePpb: sample.ozonePpb },
    note: 'Interpollated from the synthetic diurnal curve for ' + item.name + '.'
  });

  let effectivePM25 = sample.pm25;
  let effectivePM10 = sample.pm10;
  let effectiveOzonePpb = sample.ozonePpb;
  let ioRatio = 1;

  if (zoneObj.indoor) {
    const balance = massBalanceSteadyState({
      outdoorPM25: sample.pm25,
      ach: ach ?? zoneObj.ach,
      penetration: penetration ?? zoneObj.penetration,
      deposition: deposition ?? zoneObj.deposition,
      roomVolumeM3: roomVolumeM3 ?? zoneObj.roomVolumeM3,
      hvacFlowM3H: hvacFlowM3H ?? zoneObj.hvacFlowM3H,
      hvac,
      portableUnits,
      cleanerType
    });
    ioRatio = balance.ioRatio;
    effectivePM25 = balance.indoorPM25;
    effectivePM10 = sample.pm10 * ioRatio;
    effectiveOzonePpb = sample.ozonePpb * (zoneObj.ozoneRatio ?? 1);
    steps.push({
      step: 2,
      label: 'Indoor concentration after mass balance (' + zoneObj.label + ')',
      formula: 'C_ss = P * ACH * C_out / (ACH + k_d + CADR/V)',
      inputs: {
        outdoorPM25: sample.pm25,
        penetration: balance.penetration,
        ach: balance.ach,
        deposition: balance.deposition,
        totalCADRM3H: balance.totalCADRM3H,
        roomVolumeM3: balance.roomVolumeM3
      },
      result: { indoorPM25UgM3: effectivePM25, ioRatio, indoorOzonePpb: effectiveOzonePpb },
      note: 'Single-zone well-mixed steady state. Ozone uses zone ratio ' + (zoneObj.ozoneRatio ?? 1) + '.'
    });
  } else {
    steps.push({
      step: 2,
      label: 'Zone is outdoor, no filtration credit',
      formula: 'C_in = C_out (I/O = 1)',
      inputs: { zone: zoneObj.label, indoor: false },
      result: { indoorPM25UgM3: effectivePM25, ioRatio: 1 },
      note: 'Outdoor zones breathe ambient air directly.'
    });
  }

  steps.push({
    step: 3,
    label: 'Minute ventilation for ' + ventilation.ageBand + ' at ' + ventilation.activity,
    formula: 'VE = resting_VE * activity_multiplier',
    inputs: {
      restingVentilationLMin: ventilation.restingVentilationLMin,
      activityMultiplier: ventilation.activityMultiplier,
      weightKg: ventilation.weightKg
    },
    result: { minuteVentilationLMin: ventilation.minuteVentilationLMin, ventilationLMinPerKg: ventilation.ventilationLMinPerKg },
    note: 'Synthetic reference child values, not individual medical prescriptions.'
  });

  const pm25Dose = calculateInhaledDose(effectivePM25, ventilation.minuteVentilationLMin, durationMinutes, ventilation.weightKg);
  const pm10Dose = calculateInhaledDose(effectivePM10, ventilation.minuteVentilationLMin, durationMinutes, ventilation.weightKg);
  const ozoneUgM3 = ozonePpbToUgM3(effectiveOzonePpb, sample.temperatureC);
  const ozoneDose = calculateInhaledDose(ozoneUgM3, ventilation.minuteVentilationLMin, durationMinutes, ventilation.weightKg);

  steps.push({
    step: 4,
    label: 'Inhaled dose over ' + durationMinutes + ' minutes',
    formula: 'Dose (ug) = C (ug/m3) * VE (L/min) * t (min) / 1000',
    inputs: {
      pm25UgM3: effectivePM25,
      pm10UgM3: effectivePM10,
      ozoneUgM3,
      minuteVentilationLMin: ventilation.minuteVentilationLMin,
      durationMinutes
    },
    result: {
      pm25DoseUg: pm25Dose.doseUg,
      pm10DoseUg: pm10Dose.doseUg,
      ozoneDoseUg: ozoneDose.doseUg,
      totalDoseUg: pm25Dose.doseUg + pm10Dose.doseUg + ozoneDose.doseUg,
      pm25DoseUgPerKg: pm25Dose.doseUgPerKg
    },
    note: 'Dose is per synthetic reference student for this 30-minute slot.'
  });

  return {
    scenarioId: item.id,
    scenarioName: item.name,
    minutes: time,
    timeLabel: dayTimeLabel(time),
    zone: zoneObj.id,
    zoneLabel: zoneObj.label,
    ageBand: ventilation.ageBand,
    activity: ventilation.activity,
    steps,
    totalDoseUg: pm25Dose.doseUg + pm10Dose.doseUg + ozoneDose.doseUg,
    pm25DoseUg: pm25Dose.doseUg,
    pm10DoseUg: pm10Dose.doseUg,
    ozoneDoseUg: ozoneDose.doseUg,
    synthetic: true
  };
}
