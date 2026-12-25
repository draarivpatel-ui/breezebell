import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AQI_CATEGORIES,
  OZONE_8H_BREAKPOINTS,
  PM10_BREAKPOINTS,
  PM25_BREAKPOINTS_2024,
  aqiFromBreakpoints,
  aqiFromOzone,
  aqiFromPM10,
  aqiFromPM25,
  calculateAQI,
  detectDominantPollutant,
  getAQICategory,
  ozonePpbToUgM3,
  truncateConcentration,
  who24hExceedance,
  whoExceedanceRatio
} from '../src/engine/aqi.js';

const pollutantCases = [
  {
    name: 'PM2.5',
    fn: aqiFromPM25,
    breakpoints: PM25_BREAKPOINTS_2024,
    pollutant: 'pm25',
    endpoints: [0, 0, 9, 50, 9.1, 51, 35.4, 100, 35.5, 101, 55.4, 150, 55.5, 151, 125.4, 200, 125.5, 201, 225.4, 300, 225.5, 301, 325.4, 500]
  },
  {
    name: 'PM10',
    fn: aqiFromPM10,
    breakpoints: PM10_BREAKPOINTS,
    pollutant: 'pm10',
    endpoints: [0, 0, 54, 50, 55, 51, 154, 100, 155, 101, 254, 150, 255, 151, 354, 200, 355, 201, 424, 300, 425, 301, 604, 500]
  },
  {
    name: 'O3',
    fn: aqiFromOzone,
    breakpoints: OZONE_8H_BREAKPOINTS,
    pollutant: 'ozone',
    endpoints: [0, 0, 54, 50, 55, 51, 70, 100, 71, 101, 85, 150, 86, 151, 105, 200, 106, 201, 200, 300, 201, 301, 404, 500]
  }
];

// The endpoint arrays above are flattened into pairs for compact, visible cases.
for (const item of pollutantCases) {
  const pairs = [];
  for (let index = 0; index < item.endpoints.length; index += 2) {
    pairs.push([item.endpoints[index], item.endpoints[index + 1]]);
  }
  item.pairs = pairs;
  for (const [concentration, expected] of pairs) {
    test(item.name + ' EPA endpoint ' + concentration + ' maps to ' + expected, () => {
      assert.equal(item.fn(concentration), expected);
    });
  }
  item.breakpoints.forEach((row, index) => {
    test(item.name + ' piecewise midpoint tier ' + (index + 1), () => {
      const rawMidpoint = (row.cLow + row.cHigh) / 2;
      const concentration = item.pollutant === 'pm25' ? Math.floor((rawMidpoint + 1e-9) * 10) / 10 : Math.floor(rawMidpoint + 1e-9);
      const expected = Math.round(row.iLow + (concentration - row.cLow) / (row.cHigh - row.cLow) * (row.iHigh - row.iLow));
      assert.equal(item.fn(rawMidpoint), expected);
      assert.equal(aqiFromBreakpoints(rawMidpoint, item.breakpoints, item.pollutant), expected);
    });
  });
}

const truncationCases = [
  ['pm25', 9.04, 9.0],
  ['pm25', 9.11, 9.1],
  ['pm25', 35.49, 35.4],
  ['pm25', 35.50, 35.5],
  ['pm10', 54.9, 54],
  ['pm10', 55.0, 55],
  ['pm10', 154.99, 154],
  ['ozone', 54.9, 54],
  ['ozone', 55.0, 55],
  ['ozone', 85.99, 85],
  ['ozone', 86.0, 86],
  ['pm25', -4, 0]
];
for (const [pollutant, input, expected] of truncationCases) {
  test(pollutant + ' truncation ' + input + ' becomes ' + expected, () => {
    assert.equal(truncateConcentration(pollutant, input), expected);
  });
}

const truncationAQICases = [
  [aqiFromPM25, 9.04, 50],
  [aqiFromPM25, 9.11, 51],
  [aqiFromPM25, 35.49, 100],
  [aqiFromPM25, 35.50, 101],
  [aqiFromPM10, 54.9, 50],
  [aqiFromPM10, 55.0, 51],
  [aqiFromOzone, 54.9, 50],
  [aqiFromOzone, 55.0, 51]
];
for (const [fn, input, expected] of truncationAQICases) {
  test('AQI applies truncation before interpolation for ' + input, () => {
    assert.equal(fn(input), expected);
  });
}

for (const category of AQI_CATEGORIES) {
  test('category badge ' + category.id + ' has a text label and safe color roles', () => {
    assert.equal(getAQICategory(category.min).id, category.id);
    assert.equal(getAQICategory(category.max).id, category.id);
    assert.ok(category.label.length > 0);
    assert.match(category.color, /^#[0-9a-f]{6}$/i);
    assert.match(category.background, /^#[0-9a-f]{6}$/i);
  });
}

const dominantCases = [
  [{ pm25: 98, pm10: 20, ozonePpb: 30 }, 'pm25'],
  [{ pm25: 5, pm10: 265, ozonePpb: 30 }, 'pm10'],
  [{ pm25: 5, pm10: 20, ozonePpb: 88 }, 'ozone'],
  [{ pm25: 0, pm10: 0, ozonePpb: 0 }, 'pm25'],
  [{ pm25: 35.5, pm10: 155, ozonePpb: 71 }, 'pm25'],
  [{ pm25: 200, pm10: 500, ozonePpb: 180 }, 'pm10'],
  [{ pm25: 200, pm10: 20, ozonePpb: 180 }, 'ozone'],
  [{ pm25: 5, pm10: 20, ozonePpb: 180 }, 'ozone']
];
for (const [values, expected] of dominantCases) {
  test('dominant pollutant selection ' + expected + ' for ' + JSON.stringify(values), () => {
    assert.equal(detectDominantPollutant(values), expected);
    assert.equal(calculateAQI(values).dominantPollutant, expected);
  });
}

const whoCases = [
  ['pm25', 15, 1],
  ['pm25', 30, 2],
  ['pm25', 7.5, 0.5],
  ['pm10', 45, 1],
  ['pm10', 90, 2],
  ['pm10', 22.5, 0.5]
];
for (const [pollutant, concentration, expected] of whoCases) {
  test('WHO ratio ' + pollutant + ' at ' + concentration, () => {
    assert.equal(whoExceedanceRatio(pollutant, concentration), expected);
  });
}

test('WHO exceedance flags either pollutant', () => {
  const result = who24hExceedance(16, 45);
  assert.equal(result.pm25.exceeds, true);
  assert.equal(result.pm10.exceeds, false);
  assert.equal(result.anyExceedance, true);
});

test('WHO exceedance accepts clean air', () => {
  const result = who24hExceedance(5.4, 12);
  assert.equal(result.anyExceedance, false);
  assert.ok(result.pm25.ratio < 1);
});

test('calculateAQI returns all pollutant details', () => {
  const result = calculateAQI({ pm25: 98, pm10: 148, ozonePpb: 30 });
  assert.equal(result.aqi, 181);
  assert.equal(result.category.id, 'unhealthy');
  assert.equal(result.pollutants.pm25.concentration, 98);
  assert.equal(result.pollutants.pm10.concentration, 148);
  assert.equal(result.pollutants.ozone.concentration, 30);
  assert.equal(result.dominantPollutantLabel, 'PM2.5');
});

test('calculateAQI handles missing pollutants as zero', () => {
  const result = calculateAQI();
  assert.equal(result.aqi, 0);
  assert.equal(result.category.id, 'good');
});

test('AQI caps concentrations above the hazardous table', () => {
  assert.equal(aqiFromPM25(9999), 500);
  assert.equal(aqiFromPM10(9999), 500);
  assert.equal(aqiFromOzone(9999), 500);
});

test('AQI clamps negative concentrations to zero', () => {
  assert.equal(aqiFromPM25(-10), 0);
  assert.equal(aqiFromPM10(-10), 0);
  assert.equal(aqiFromOzone(-10), 0);
});

test('ozone conversion uses molecular weight and temperature', () => {
  assert.ok(Math.abs(ozonePpbToUgM3(1, 25) - 1.963190184) < 0.0001);
  assert.ok(ozonePpbToUgM3(88, 25) > 170);
  assert.equal(ozonePpbToUgM3(0, 25), 0);
});

test('invalid pollutant names are rejected', () => {
  assert.throws(() => truncateConcentration('lead', 4), RangeError);
  assert.throws(() => whoExceedanceRatio('ozone', 4), RangeError);
});

test('non-finite concentrations are rejected by truncation', () => {
  assert.throws(() => truncateConcentration('pm25', NaN), TypeError);
  assert.throws(() => truncateConcentration('pm10', Infinity), TypeError);
});

test('category labels cover all six EPA tiers', () => {
  assert.deepEqual(AQI_CATEGORIES.map((category) => category.min), [0, 51, 101, 151, 201, 301]);
  assert.deepEqual(AQI_CATEGORIES.map((category) => category.max), [50, 100, 150, 200, 300, 500]);
});
