export const WHO_24H_GUIDELINES = Object.freeze({
  pm25: 15,
  pm10: 45
});

function breakpoint(cLow, cHigh, iLow, iHigh, category) {
  return Object.freeze({
    cLow,
    cHigh,
    iLow,
    iHigh,
    concentrationLow: cLow,
    concentrationHigh: cHigh,
    aqiLow: iLow,
    aqiHigh: iHigh,
    category
  });
}

/** EPA 2024 revised 24-hour PM2.5 breakpoints, ug/m3. */
export const PM25_BREAKPOINTS_2024 = Object.freeze([
  breakpoint(0, 9.0, 0, 50, 'Good'),
  breakpoint(9.1, 35.4, 51, 100, 'Moderate'),
  breakpoint(35.5, 55.4, 101, 150, 'Unhealthy for Sensitive Groups'),
  breakpoint(55.5, 125.4, 151, 200, 'Unhealthy'),
  breakpoint(125.5, 225.4, 201, 300, 'Very Unhealthy'),
  breakpoint(225.5, 325.4, 301, 500, 'Hazardous')
]);

/** EPA 24-hour PM10 breakpoints, integer ug/m3. */
export const PM10_BREAKPOINTS = Object.freeze([
  breakpoint(0, 54, 0, 50, 'Good'),
  breakpoint(55, 154, 51, 100, 'Moderate'),
  breakpoint(155, 254, 101, 150, 'Unhealthy for Sensitive Groups'),
  breakpoint(255, 354, 151, 200, 'Unhealthy'),
  breakpoint(355, 424, 201, 300, 'Very Unhealthy'),
  breakpoint(425, 604, 301, 500, 'Hazardous')
]);

/** EPA 8-hour ozone breakpoints, integer ppb. */
export const OZONE_8H_BREAKPOINTS = Object.freeze([
  breakpoint(0, 54, 0, 50, 'Good'),
  breakpoint(55, 70, 51, 100, 'Moderate'),
  breakpoint(71, 85, 101, 150, 'Unhealthy for Sensitive Groups'),
  breakpoint(86, 105, 151, 200, 'Unhealthy'),
  breakpoint(106, 200, 201, 300, 'Very Unhealthy'),
  breakpoint(201, 404, 301, 500, 'Hazardous')
]);

export const PM25_BREAKPOINTS = PM25_BREAKPOINTS_2024;
export const O3_8H_BREAKPOINTS = OZONE_8H_BREAKPOINTS;

export const AQI_CATEGORIES = Object.freeze([
  Object.freeze({
    id: 'good',
    label: 'Good',
    shortLabel: 'Good',
    min: 0,
    max: 50,
    color: '#10746b',
    background: '#e5f6f1',
    foreground: '#10534d',
    description: 'Air quality is satisfactory for outdoor activity.'
  }),
  Object.freeze({
    id: 'moderate',
    label: 'Moderate',
    shortLabel: 'Moderate',
    min: 51,
    max: 100,
    color: '#8f5200',
    background: '#fff3d6',
    foreground: '#704200',
    description: 'Sensitive cohorts should watch symptoms and intensity.'
  }),
  Object.freeze({
    id: 'usg',
    label: 'Unhealthy for Sensitive Groups',
    shortLabel: 'Sensitive groups',
    min: 101,
    max: 150,
    color: '#b84b19',
    background: '#fff0e8',
    foreground: '#7d2d0e',
    description: 'Reduce prolonged or vigorous outdoor exposure for sensitive cohorts.'
  }),
  Object.freeze({
    id: 'unhealthy',
    label: 'Unhealthy',
    shortLabel: 'Unhealthy',
    min: 151,
    max: 200,
    color: '#a32678',
    background: '#fbeaf5',
    foreground: '#701650',
    description: 'Move outdoor activity to a cleaner time or filtered space.'
  }),
  Object.freeze({
    id: 'very-unhealthy',
    label: 'Very Unhealthy',
    shortLabel: 'Very unhealthy',
    min: 201,
    max: 300,
    color: '#6543b8',
    background: '#f0ebff',
    foreground: '#42287e',
    description: 'Avoid outdoor exertion and use filtered indoor spaces.'
  }),
  Object.freeze({
    id: 'hazardous',
    label: 'Hazardous',
    shortLabel: 'Hazardous',
    min: 301,
    max: 500,
    color: '#7f1d1d',
    background: '#fde8e8',
    foreground: '#5f1414',
    description: 'Emergency-level air quality. Follow local health instructions.'
  })
]);

export const POLLUTANT_LABELS = Object.freeze({
  pm25: 'PM2.5',
  pm10: 'PM10',
  ozone: 'O3'
});

export function normalizePollutant(pollutant) {
  const value = String(pollutant).toLowerCase().replace(/[^a-z0-9]/g, '');
  if (value === 'pm25' || value === 'pm2' || value === 'fineparticulate') return 'pm25';
  if (value === 'pm10' || value === 'coarseparticulate') return 'pm10';
  if (value === 'o3' || value === 'ozone' || value === 'ozone8h') return 'ozone';
  throw new RangeError('Unknown pollutant: ' + pollutant);
}

export function truncateConcentration(pollutant, value) {
  const id = normalizePollutant(pollutant);
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) throw new TypeError('Concentration must be finite.');
  const nonNegative = Math.max(0, numeric);
  if (id === 'pm25') return Math.floor((nonNegative + 1e-9) * 10) / 10;
  return Math.floor(nonNegative + 1e-9);
}

export function breakpointsFor(pollutant) {
  const id = normalizePollutant(pollutant);
  if (id === 'pm25') return PM25_BREAKPOINTS_2024;
  if (id === 'pm10') return PM10_BREAKPOINTS;
  return OZONE_8H_BREAKPOINTS;
}

export function aqiFromBreakpoints(value, breakpoints, pollutant = undefined) {
  if (!Array.isArray(breakpoints) || breakpoints.length === 0) {
    throw new TypeError('Breakpoints are required.');
  }
  const id = pollutant ?? (breakpoints === PM10_BREAKPOINTS ? 'pm10' : breakpoints === OZONE_8H_BREAKPOINTS ? 'ozone' : 'pm25');
  const concentration = truncateConcentration(id, value);
  const first = breakpoints[0];
  const last = breakpoints[breakpoints.length - 1];
  if (concentration <= first.cLow) return first.iLow;
  if (concentration >= last.cHigh) return last.iHigh;
  const selected = breakpoints.find((row) => concentration >= row.cLow && concentration <= row.cHigh);
  if (!selected) {
    const next = breakpoints.find((row) => row.cLow > concentration);
    if (next) return next.iLow;
    return last.iHigh;
  }
  const fraction = (concentration - selected.cLow) / (selected.cHigh - selected.cLow);
  return Math.round(selected.iLow + fraction * (selected.iHigh - selected.iLow));
}

export function aqiFromPM25(value) {
  return aqiFromBreakpoints(value, PM25_BREAKPOINTS_2024, 'pm25');
}

export function aqiFromPM10(value) {
  return aqiFromBreakpoints(value, PM10_BREAKPOINTS, 'pm10');
}

export function aqiFromOzone(value) {
  return aqiFromBreakpoints(value, OZONE_8H_BREAKPOINTS, 'ozone');
}

export const aqiFromPm25 = aqiFromPM25;
export const aqiFromPm10 = aqiFromPM10;
export const pm25ToAQI = aqiFromPM25;
export const pm10ToAQI = aqiFromPM10;
export const ozoneToAQI = aqiFromOzone;

export function getAQICategory(aqi) {
  const numeric = Math.max(0, Math.min(500, Number(aqi) || 0));
  return AQI_CATEGORIES.find((category) => numeric >= category.min && numeric <= category.max) || AQI_CATEGORIES[5];
}

export const categoryForAQI = getAQICategory;

export function whoExceedanceRatio(pollutant, concentration) {
  const id = normalizePollutant(pollutant);
  if (id === 'ozone') throw new RangeError('WHO 24-hour ratio is defined here for PM2.5 and PM10.');
  const numeric = Math.max(0, Number(concentration) || 0);
  return numeric / WHO_24H_GUIDELINES[id];
}

export function who24hExceedance(pm25 = 0, pm10 = 0) {
  const pm25Ratio = whoExceedanceRatio('pm25', pm25);
  const pm10Ratio = whoExceedanceRatio('pm10', pm10);
  return {
    pm25: { guideline: 15, ratio: pm25Ratio, exceeds: pm25Ratio > 1 },
    pm10: { guideline: 45, ratio: pm10Ratio, exceeds: pm10Ratio > 1 },
    anyExceedance: pm25Ratio > 1 || pm10Ratio > 1
  };
}

export function detectDominantPollutant(values = {}) {
  const candidates = [
    { id: 'pm25', aqi: aqiFromPM25(values.pm25 ?? values.pm2_5 ?? 0) },
    { id: 'pm10', aqi: aqiFromPM10(values.pm10 ?? 0) },
    { id: 'ozone', aqi: aqiFromOzone(values.ozonePpb ?? values.ozone ?? values.o3 ?? 0) }
  ];
  candidates.sort((a, b) => b.aqi - a.aqi || ['pm25', 'pm10', 'ozone'].indexOf(a.id) - ['pm25', 'pm10', 'ozone'].indexOf(b.id));
  return candidates[0].id;
}

export function calculateAQI(values = {}) {
  const pm25 = Math.max(0, Number(values.pm25 ?? values.pm2_5 ?? 0) || 0);
  const pm10 = Math.max(0, Number(values.pm10 ?? 0) || 0);
  const ozonePpb = Math.max(0, Number(values.ozonePpb ?? values.ozone ?? values.o3 ?? 0) || 0);
  const pollutants = {
    pm25: {
      id: 'pm25',
      label: 'PM2.5',
      concentration: truncateConcentration('pm25', pm25),
      units: 'ug/m3',
      aqi: aqiFromPM25(pm25)
    },
    pm10: {
      id: 'pm10',
      label: 'PM10',
      concentration: truncateConcentration('pm10', pm10),
      units: 'ug/m3',
      aqi: aqiFromPM10(pm10)
    },
    ozone: {
      id: 'ozone',
      label: 'O3',
      concentration: truncateConcentration('ozone', ozonePpb),
      units: 'ppb',
      aqi: aqiFromOzone(ozonePpb)
    }
  };
  Object.values(pollutants).forEach((pollutant) => {
    pollutant.category = getAQICategory(pollutant.aqi);
  });
  const dominantPollutant = detectDominantPollutant({ pm25, pm10, ozonePpb });
  const dominant = pollutants[dominantPollutant];
  return {
    aqi: dominant.aqi,
    category: dominant.category,
    dominantPollutant,
    dominantPollutantLabel: POLLUTANT_LABELS[dominantPollutant],
    dominantConcentration: dominant.concentration,
    pollutants,
    who: who24hExceedance(pm25, pm10),
    whoExceedanceRatio: who24hExceedance(pm25, pm10).pm25.ratio
  };
}

export const computeAQI = calculateAQI;
export const getAQI = calculateAQI;

export function ozonePpbToUgM3(ppb, temperatureC = 25) {
  const numeric = Math.max(0, Number(ppb) || 0);
  const kelvin = Math.max(1, Number(temperatureC) + 273.15 || 298.15);
  const molarVolume = 24.45 * (kelvin / 298.15);
  return numeric * 48 / molarVolume;
}
