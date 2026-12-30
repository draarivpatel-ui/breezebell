import { ozonePpbToUgM3 } from './aqi.js';

export const AGE_BANDS = Object.freeze({
  'Ages 5-8': Object.freeze({
    id: 'ages-5-8',
    label: 'Ages 5-8',
    weightKg: 25,
    restingVentilationLMin: 6,
    note: 'Synthetic reference child for ventilation comparisons.'
  }),
  'Ages 9-12': Object.freeze({
    id: 'ages-9-12',
    label: 'Ages 9-12',
    weightKg: 38,
    restingVentilationLMin: 7.5,
    note: 'Synthetic reference child for ventilation comparisons.'
  }),
  'Ages 13-17': Object.freeze({
    id: 'ages-13-17',
    label: 'Ages 13-17',
    weightKg: 58,
    restingVentilationLMin: 9,
    note: 'Synthetic reference adolescent for ventilation comparisons.'
  })
});

export const ACTIVITY_TIERS = Object.freeze({
  'Resting/Reading': Object.freeze({
    id: 'resting',
    label: 'Resting/Reading',
    multiplier: 1,
    met: 1.2,
    description: 'Quiet classroom reading or resting.'
  }),
  'Walking/Light Recess': Object.freeze({
    id: 'walking',
    label: 'Walking/Light Recess',
    multiplier: 1.8,
    met: 2.5,
    description: 'Walking, light recess, and casual movement.'
  }),
  'Active Playground': Object.freeze({
    id: 'active',
    label: 'Active Playground',
    multiplier: 3.2,
    met: 5,
    description: 'Active play with repeated movement.'
  }),
  'Vigorous PE/Sports': Object.freeze({
    id: 'vigorous',
    label: 'Vigorous PE/Sports',
    multiplier: 5.2,
    met: 8,
    description: 'Vigorous exercise with elevated minute ventilation.'
  })
});

export const AGE_BAND_LIST = Object.freeze(Object.values(AGE_BANDS));
export const ACTIVITY_TIER_LIST = Object.freeze(Object.values(ACTIVITY_TIERS));

export const HVAC_PROFILES = Object.freeze({
  None: Object.freeze({ id: 'none', label: 'None', efficiency: 0, description: 'No HVAC filtration credit.' }),
  'MERV-8': Object.freeze({ id: 'merv-8', label: 'MERV-8', efficiency: 0.25, description: 'Educational PM2.5 efficiency assumption for a MERV-8 filter.' }),
  'MERV-13': Object.freeze({ id: 'merv-13', label: 'MERV-13', efficiency: 0.85, description: 'Educational PM2.5 efficiency assumption for a MERV-13 filter.' })
});

export const CORSI_ROSENTHAL_CADR_M3H = 300;
export const HEPA_CADR_M3H = 250;
export const DEFAULT_ROOM_VOLUME_M3 = 240;
export const DEFAULT_HVAC_FLOW_M3H = 600;

export function normalizeAgeBand(value = 'Ages 9-12') {
  if (typeof value === 'number') return AGE_BAND_LIST[value] || AGE_BANDS['Ages 9-12'];
  const text = String(value);
  return Object.values(AGE_BANDS).find((band) => band.label === text || band.id === text) || AGE_BANDS['Ages 9-12'];
}

export function normalizeActivity(value = 'Resting/Reading') {
  if (typeof value === 'number') return ACTIVITY_TIER_LIST[value] || ACTIVITY_TIERS['Resting/Reading'];
  const text = String(value);
  return Object.values(ACTIVITY_TIERS).find((tier) => tier.label === text || tier.id === text) || ACTIVITY_TIERS['Resting/Reading'];
}

export function normalizeHvac(value = 'None') {
  const text = String(value);
  return Object.values(HVAC_PROFILES).find((profile) => profile.label === text || profile.id === text) || HVAC_PROFILES.None;
}

export function getVentilation(ageBand = 'Ages 9-12', activity = 'Resting/Reading') {
  const band = normalizeAgeBand(ageBand);
  const tier = normalizeActivity(activity);
  const minuteVentilationLMin = band.restingVentilationLMin * tier.multiplier;
  return {
    ageBand: band.label,
    ageBandId: band.id,
    activity: tier.label,
    activityId: tier.id,
    weightKg: band.weightKg,
    restingVentilationLMin: band.restingVentilationLMin,
    activityMultiplier: tier.multiplier,
    met: tier.met,
    minuteVentilationLMin,
    ventilationLMin: minuteVentilationLMin,
    ventilationLMinPerKg: minuteVentilationLMin / band.weightKg,
    lMinPerKg: minuteVentilationLMin / band.weightKg
  };
}

export const minuteVentilation = getVentilation;
export const pediatricVentilation = getVentilation;

export function calculateInhaledDose(concentrationUgM3, minuteVentilationLMin, durationMinutes, weightKg = 1) {
  const concentration = Math.max(0, Number(concentrationUgM3) || 0);
  const ventilation = Math.max(0, Number(minuteVentilationLMin) || 0);
  const duration = Math.max(0, Number(durationMinutes) || 0);
  const weight = Math.max(0.001, Number(weightKg) || 1);
  const volumeM3 = ventilation * duration / 1000;
  const doseUg = concentration * volumeM3;
  return {
    concentrationUgM3: concentration,
    minuteVentilationLMin: ventilation,
    durationMinutes: duration,
    weightKg: weight,
    volumeM3,
    doseUg,
    ug: doseUg,
    doseUgPerKg: doseUg / weight
  };
}

export function inhaledDose({
  concentrationUgM3 = undefined,
  concentration = undefined,
  pollutant = 'pm25',
  ozonePbp = undefined,
  ozonePpb = undefined,
  temperatureC = 25,
  ageBand = 'Ages 9-12',
  activity = 'Resting/Reading',
  durationMinutes = 30,
  weightKg = undefined
} = {}) {
  const ventilation = getVentilation(ageBand, activity);
  let concentrationUg = Number(concentrationUgM3 ?? concentration ?? 0) || 0;
  const ozoneValue = ozonePpb ?? ozonePbp;
  if (String(pollutant).toLowerCase().includes('ozone') || String(pollutant).toLowerCase() === 'o3' || ozoneValue !== undefined) {
    concentrationUg = ozonePpbToUgM3(ozoneValue ?? concentrationUg, temperatureC);
  }
  const result = calculateInhaledDose(
    concentrationUg,
    ventilation.minuteVentilationLMin,
    durationMinutes,
    weightKg ?? ventilation.weightKg
  );
  return { ...ventilation, ...result, pollutant, concentrationUgM3: concentrationUg };
}

export const inhaledDoseUg = inhaledDose;
export const pediatricDose = inhaledDose;

export function filtrationCADR({
  hvac = 'None',
  hvacFlowM3H = DEFAULT_HVAC_FLOW_M3H,
  portableUnits = 0,
  cleanerType = 'Corsi-Rosenthal',
  portableCADRM3H = undefined,
  roomVolumeM3 = DEFAULT_ROOM_VOLUME_M3
} = {}) {
  const profile = normalizeHvac(hvac);
  const volume = Math.max(1, Number(roomVolumeM3) || DEFAULT_ROOM_VOLUME_M3);
  const flow = Math.max(0, Number(hvacFlowM3H) || 0);
  const units = Math.max(0, Math.min(4, Math.floor(Number(portableUnits) || 0)));
  const unitCad = portableCADRM3H ?? (String(cleanerType).toLowerCase().includes('hepa') ? HEPA_CADR_M3H : CORSI_ROSENTHAL_CADR_M3H);
  const hvacCADRM3H = flow * profile.efficiency;
  const portableCADR = units * Math.max(0, Number(unitCad) || 0);
  const totalCADRM3H = hvacCADRM3H + portableCADR;
  return {
    hvac: profile.label,
    hvacEfficiency: profile.efficiency,
    hvacFlowM3H: flow,
    hvacCADRM3H,
    cleanerType: String(cleanerType).toLowerCase().includes('hepa') ? 'HEPA' : 'Corsi-Rosenthal',
    portableUnits: units,
    portableCADRM3H: portableCADR,
    totalCADRM3H,
    roomVolumeM3: volume,
    cadPerVolume: totalCADRM3H / volume
  };
}

export const calculateCADR = filtrationCADR;

export function massBalanceSteadyState({
  outdoorPM25 = undefined,
  outdoorConcentration = undefined,
  ach = 1.2,
  lambdaV = undefined,
  penetration = 0.8,
  P = undefined,
  deposition = 0.2,
  kd = undefined,
  hvac = 'None',
  hvacFlowM3H = DEFAULT_HVAC_FLOW_M3H,
  portableUnits = 0,
  cleanerType = 'Corsi-Rosenthal',
  portableCADRM3H = undefined,
  roomVolumeM3 = DEFAULT_ROOM_VOLUME_M3
} = {}) {
  const outdoor = Math.max(0, Number(outdoorPM25 ?? outdoorConcentration ?? 0) || 0);
  const airExchange = Math.max(0, Number(lambdaV ?? ach) || 0);
  const penetrationFactor = Math.max(0, Number(P ?? penetration) || 0);
  const depositionRate = Math.max(0, Number(kd ?? deposition) || 0);
  const cadr = filtrationCADR({ hvac, hvacFlowM3H, portableUnits, cleanerType, portableCADRM3H, roomVolumeM3 });
  const removalRate = airExchange + depositionRate + cadr.cadPerVolume;
  const sourceRate = penetrationFactor * airExchange * outdoor;
  const steadyState = removalRate > 0 ? sourceRate / removalRate : 0;
  return {
    outdoorPM25: outdoor,
    indoorPM25: steadyState,
    steadyStatePM25: steadyState,
    indoorConcentrationUgM3: steadyState,
    ioRatio: outdoor > 0 ? steadyState / outdoor : 0,
    indoorToOutdoorRatio: outdoor > 0 ? steadyState / outdoor : 0,
    ach: airExchange,
    lambdaV: airExchange,
    penetration: penetrationFactor,
    deposition: depositionRate,
    removalRatePerHour: removalRate,
    sourceRateUgM3PerHour: sourceRate,
    ...cadr
  };
}

export const indoorSteadyState = massBalanceSteadyState;
export const computeIndoorPM25 = massBalanceSteadyState;

export function indoorConcentrationAtTime({
  initialIndoorPM25 = 0,
  outdoorPM25 = 0,
  hours = 1,
  ...options
} = {}) {
  const steady = massBalanceSteadyState({ outdoorPM25, ...options });
  const initial = Math.max(0, Number(initialIndoorPM25) || 0);
  const time = Math.max(0, Number(hours) || 0);
  const rate = steady.removalRatePerHour;
  const concentration = steady.steadyStatePM25 + (initial - steady.steadyStatePM25) * Math.exp(-rate * time);
  return {
    ...steady,
    initialIndoorPM25: initial,
    hours: time,
    indoorPM25: concentration,
    indoorConcentrationUgM3: concentration,
    ioRatio: steady.outdoorPM25 > 0 ? concentration / steady.outdoorPM25 : 0
  };
}

export const exponentialIndoorDecay = indoorConcentrationAtTime;

export function timeToClear50PercentMinutes(options = {}) {
  const steady = massBalanceSteadyState(options);
  if (steady.removalRatePerHour <= 0) return Infinity;
  return Math.log(2) / steady.removalRatePerHour * 60;
}

export const timeToClear50 = timeToClear50PercentMinutes;
export const halfLifeMinutes = timeToClear50PercentMinutes;

export function filtrationScenario(options = {}) {
  const {
    ageBand = 'Ages 9-12',
    activity = 'Resting/Reading',
    durationMinutes = 60,
    outdoorPM25 = 35,
    ...shared
  } = options;
  const baseline = massBalanceSteadyState({
    ...shared,
    outdoorPM25,
    hvac: 'None',
    hvacFlowM3H: 0,
    portableUnits: 0
  });
  const filtered = massBalanceSteadyState({ ...shared, outdoorPM25 });
  const ventilation = getVentilation(ageBand, activity);
  const baselineDose = calculateInhaledDose(
    baseline.indoorPM25,
    ventilation.minuteVentilationLMin,
    durationMinutes,
    ventilation.weightKg
  );
  const filteredDose = calculateInhaledDose(
    filtered.indoorPM25,
    ventilation.minuteVentilationLMin,
    durationMinutes,
    ventilation.weightKg
  );
  const savedUg = Math.max(0, baselineDose.doseUg - filteredDose.doseUg);
  const savedPercent = baselineDose.doseUg > 0 ? savedUg / baselineDose.doseUg * 100 : 0;
  return {
    outdoorPM25,
    ageBand: ventilation.ageBand,
    activity: ventilation.activity,
    durationMinutes,
    baseline,
    filtered,
    baselineDoseUg: baselineDose.doseUg,
    filteredDoseUg: filteredDose.doseUg,
    baselineDoseUgPerKg: baselineDose.doseUgPerKg,
    filteredDoseUgPerKg: filteredDose.doseUgPerKg,
    doseSavedUg: savedUg,
    doseSavedPercent: savedPercent,
    inhaledDoseSavedPercent: savedPercent,
    timeToClear50PercentMinutes: timeToClear50PercentMinutes({ ...shared, outdoorPM25 })
  };
}

export const computeFiltrationScenario = filtrationScenario;
export const doseSavedPercent = (options = {}) => filtrationScenario(options).doseSavedPercent;

export function exposureSummary(options = {}) {
  const filtration = filtrationScenario(options);
  const ventilation = getVentilation(options.ageBand, options.activity);
  return {
    ...filtration,
    ventilation,
    vigorousToRestingRatio: getVentilation(options.ageBand, 'Vigorous PE/Sports').minuteVentilationLMin / getVentilation(options.ageBand, 'Resting/Reading').minuteVentilationLMin
  };
}

export function filtrationSensitivityCurve(options = {}) {
  if (options == null || typeof options !== 'object') options = {};
  const {
    outdoorPM25: rawOutdoorPM25 = 35,
    ageBand: rawAgeBand = 'Ages 9-12',
    activity: rawActivity = 'Resting/Reading',
    durationMinutes: rawDurationMinutes = 60,
    roomVolumeM3: rawRoomVolumeM3 = DEFAULT_ROOM_VOLUME_M3,
    ach: rawAch = 1.2,
    penetration: rawPenetration = 0.8,
    deposition: rawDeposition = 0.2,
    hvacFlowM3H: rawHvacFlowM3H = DEFAULT_HVAC_FLOW_M3H,
    cleanerType = 'Corsi-Rosenthal'
  } = options;
  const finiteOr = (value, fallback) => (Number.isFinite(Number(value)) ? value : fallback);
  const outdoorPM25 = Math.max(0, finiteOr(rawOutdoorPM25, 0));
  const ventilation = getVentilation(rawAgeBand, rawActivity);
  const ageBand = ventilation.ageBand;
  const activity = ventilation.activity;
  const durationMinutes = Math.max(0, finiteOr(rawDurationMinutes, 0));
  const roomVolumeM3 = finiteOr(rawRoomVolumeM3, DEFAULT_ROOM_VOLUME_M3);
  const ach = finiteOr(rawAch, 0);
  const penetration = finiteOr(rawPenetration, 0);
  const deposition = finiteOr(rawDeposition, 0);
  const hvacFlowM3H = finiteOr(rawHvacFlowM3H, 0);
  const hvacTiers = ['None', 'MERV-8', 'MERV-13'];
  const maxUnits = 4;
  const points = [];
  for (const hvac of hvacTiers) {
    for (let units = 0; units <= maxUnits; units += 1) {
      const scenario = filtrationScenario({
        outdoorPM25,
        ageBand,
        activity,
        durationMinutes,
        roomVolumeM3,
        ach,
        penetration,
        deposition,
        hvacFlowM3H,
        cleanerType,
        hvac,
        portableUnits: units
      });
      points.push({
        hvac,
        portableUnits: units,
        indoorPM25: scenario.filtered.indoorPM25,
        ioRatio: scenario.filtered.ioRatio,
        totalCADRM3H: scenario.filtered.totalCADRM3H,
        doseSavedPercent: scenario.doseSavedPercent,
        doseSavedUg: scenario.doseSavedUg,
        filteredDoseUg: scenario.filteredDoseUg,
        baselineDoseUg: scenario.baselineDoseUg
      });
    }
  }
  const maxDoseSavedPercent = points.reduce((max, point) => Math.max(max, point.doseSavedPercent), 0);
  const minIndoorPM25 = points.reduce((min, point) => Math.min(min, point.indoorPM25), Infinity);
  const maxIndoorPM25 = points.reduce((max, point) => Math.max(max, point.indoorPM25), 0);
  return {
    outdoorPM25,
    ageBand,
    activity,
    durationMinutes,
    points,
    hvacTiers,
    maxUnits,
    maxDoseSavedPercent,
    minIndoorPM25,
    maxIndoorPM25,
    synthetic: true
  };
}
