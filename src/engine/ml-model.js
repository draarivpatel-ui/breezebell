import { calculateAQI } from './aqi.js';
import { mulberry32, seededShuffle } from './rng.js';
import {
  ACTIVITY_TIER_LIST,
  AGE_BAND_LIST,
  HVAC_PROFILES,
  getVentilation,
  massBalanceSteadyState
} from './exposure.js';
import {
  SCHOOL_SLOTS,
  SCENARIOS,
  ZONE_LIST,
  normalizeZone,
  sampleScenario
} from './scheduler.js';

export const ML_CLASSES = Object.freeze([
  Object.freeze({ id: 'go', label: 'Go Full Outdoor', shortLabel: 'Go outdoor', color: '#147d73' }),
  Object.freeze({ id: 'shorten', label: 'Shorten & Reduce Intensity', shortLabel: 'Shorten', color: '#8f5200' }),
  Object.freeze({ id: 'filtered', label: 'Move to Filtered Indoor', shortLabel: 'Filtered indoor', color: '#3182ce' }),
  Object.freeze({ id: 'alert', label: 'Indoor + Asthma Action Alert', shortLabel: 'Action alert', color: '#a32678' })
]);

export const FEATURE_NAMES = Object.freeze([
  'pm25_scaled',
  'pm10_scaled',
  'ozone_scaled',
  'activity_scaled',
  'outdoor_flag',
  'io_ratio',
  'filtration_scaled',
  'portable_units_scaled',
  'age_scaled',
  'sensitive_cohort_share',
  'temperature_scaled',
  'humidity_scaled',
  'outdoor_pm25_interaction',
  'outdoor_ozone_interaction',
  'vigorous_pm25_interaction',
  'sensitive_risk_interaction',
  'severe_exposure_flag',
  'sensitive_severe_interaction',
  'vigorous_severe_interaction',
  'moderate_exposure_flag',
  'elevated_exposure_flag'
]);

export const DEFAULT_ML_SEED = 0xBEEB311;
export const TRAINING_SAMPLE_COUNT = 480;
export const HELD_OUT_SAMPLE_COUNT = 160;
export const SYNTHETIC_SAMPLE_COUNT = TRAINING_SAMPLE_COUNT + HELD_OUT_SAMPLE_COUNT;

const HVAC_LIST = Object.freeze(Object.values(HVAC_PROFILES));

function activityIndex(value) {
  const index = ACTIVITY_TIER_LIST.findIndex((tier) => tier.label === value || tier.id === value);
  return index < 0 ? 0 : index;
}

function ageIndex(value) {
  const index = AGE_BAND_LIST.findIndex((band) => band.label === value || band.id === value);
  return index < 0 ? 1 : index;
}

function filtrationIndex(value) {
  const index = HVAC_LIST.findIndex((profile) => profile.label === value || profile.id === value);
  return index < 0 ? 0 : index;
}

function effectiveConcentrations(observation) {
  const zone = normalizeZone(observation.zone || 'outdoor-blacktop');
  const ioRatio = zone.indoor ? Number(observation.ioRatio ?? 1) : 1;
  const ozoneRatio = zone.indoor ? Number(observation.ozoneRatio ?? zone.ozoneRatio ?? 1) : 1;
  return {
    pm25: Math.max(0, Number(observation.pm25) || 0) * ioRatio,
    pm10: Math.max(0, Number(observation.pm10) || 0) * ioRatio,
    ozonePpb: Math.max(0, Number(observation.ozonePpb ?? observation.ozone) || 0) * ozoneRatio
  };
}

export function labelForObservation(observation) {
  const effective = effectiveConcentrations(observation);
  const activity = activityIndex(observation.activity);
  const sensitiveShare = Math.max(0, Math.min(1, Number(observation.sensitiveCohortShare) || 0));
  const severe = effective.pm25 >= 55.5 || effective.pm10 >= 255 || effective.ozonePpb >= 86;
  const moderate = effective.pm25 >= 35.5 || effective.pm10 >= 155 || effective.ozonePpb >= 71;
  const elevated = effective.pm25 >= 9.1 || effective.pm10 >= 55 || effective.ozonePpb >= 55;
  if (severe && (sensitiveShare >= 0.6 || activity === 3)) return 3;
  if (severe || moderate) return 2;
  if (elevated || (activity >= 2 && effective.pm25 >= 5.5)) return 1;
  return 0;
}

export function createFeatureVector(observation = {}) {
  const zone = normalizeZone(observation.zone || 'outdoor-blacktop');
  const effective = effectiveConcentrations(observation);
  const activity = activityIndex(observation.activity || 'Resting/Reading');
  const outdoor = zone.indoor ? 0 : 1;
  const pm25Raw = Math.max(0, Number(observation.pm25) || 0);
  const ozoneRaw = Math.max(0, Number(observation.ozonePpb ?? observation.ozone) || 0);
  const pm10Raw = Math.max(0, Number(observation.pm10) || 0);
  const sensitive = Math.max(0, Math.min(1, Number(observation.sensitiveCohortShare) || 0));
  const risk = Math.max(effective.pm25 / 100, effective.pm10 / 300, effective.ozonePpb / 100);
  const severe = effective.pm25 >= 55.5 || effective.pm10 >= 255 || effective.ozonePpb >= 86;
  const moderate = effective.pm25 >= 35.5 || effective.pm10 >= 155 || effective.ozonePpb >= 71;
  const elevated = effective.pm25 >= 9.1 || effective.pm10 >= 55 || effective.ozonePpb >= 55;
  return [
    effective.pm25 / 100,
    effective.pm10 / 300,
    effective.ozonePpb / 100,
    activity / 3,
    outdoor,
    zone.indoor ? Number(observation.ioRatio ?? 1) : 1,
    filtrationIndex(observation.hvac || 'None') / 2,
    Math.max(0, Math.min(4, Number(observation.portableUnits) || 0)) / 4,
    ageIndex(observation.ageBand || 'Ages 9-12') / 2,
    sensitive,
    Math.max(0, Number(observation.temperatureC) || 0) / 40,
    Math.max(0, Number(observation.humidity) || 0) / 100,
    outdoor * pm25Raw / 100,
    outdoor * ozoneRaw / 100,
    (activity === 3 ? 1 : 0) * effective.pm25 / 100,
    sensitive * risk,
    severe ? 1 : 0,
    severe ? sensitive : 0,
    severe && activity === 3 ? 1 : 0,
    moderate ? 1 : 0,
    elevated ? 1 : 0
  ];
}

export function generateSyntheticCohort({ seed = DEFAULT_ML_SEED, count = SYNTHETIC_SAMPLE_COUNT } = {}) {
  const random = mulberry32(seed);
  const total = Math.max(1, Math.floor(Number(count) || SYNTHETIC_SAMPLE_COUNT));
  const observations = [];
  for (let index = 0; index < total; index += 1) {
    const scenario = SCENARIOS[index % SCENARIOS.length];
    const slot = SCHOOL_SLOTS[Math.floor(random() * SCHOOL_SLOTS.length)];
    const curve = sampleScenario(scenario, slot.minutes);
    const activityTier = ACTIVITY_TIER_LIST[Math.floor(random() * ACTIVITY_TIER_LIST.length)];
    const zone = ZONE_LIST[Math.floor(random() * ZONE_LIST.length)];
    const ageBand = AGE_BAND_LIST[Math.floor(random() * AGE_BAND_LIST.length)];
    const hvac = HVAC_LIST[Math.floor(random() * HVAC_LIST.length)];
    const portableUnits = Math.floor(random() * 5);
    const sensitiveCohortShare = random();
    const jitter = 0.9 + random() * 0.2;
    const pm25 = Math.max(0, curve.pm25 * jitter);
    const pm10 = Math.max(0, curve.pm10 * jitter);
    const ozonePpb = Math.max(0, curve.ozonePpb * (0.94 + random() * 0.12));
    const indoor = zone.indoor ? massBalanceSteadyState({
      outdoorPM25: pm25,
      ach: zone.ach,
      penetration: zone.penetration,
      deposition: zone.deposition,
      roomVolumeM3: zone.roomVolumeM3,
      hvacFlowM3H: zone.hvacFlowM3H,
      hvac: hvac.label,
      portableUnits,
      cleanerType: 'Corsi-Rosenthal'
    }) : null;
    const observation = {
      id: 'SYN-' + String(index + 1).padStart(4, '0'),
      synthetic: true,
      scenarioId: scenario.id,
      minutes: slot.minutes,
      time: slot.time,
      pm25,
      pm10,
      ozonePpb,
      temperatureC: curve.temperatureC,
      humidity: curve.humidity,
      activity: activityTier.label,
      zone: zone.id,
      ozoneRatio: zone.ozoneRatio ?? 1,
      ageBand: ageBand.label,
      hvac: hvac.label,
      portableUnits,
      sensitiveCohortShare,
      ioRatio: indoor ? indoor.ioRatio : 1,
      ventilation: getVentilation(ageBand.label, activityTier.label)
    };
    observation.features = createFeatureVector(observation);
    observation.label = labelForObservation(observation);
    observation.labelName = ML_CLASSES[observation.label].label;
    observations.push(observation);
  }
  return observations;
}

export function splitCohort(observations, seed = DEFAULT_ML_SEED) {
  const shuffled = seededShuffle(observations, (seed ^ 0x9e3779b9) >>> 0);
  const trainSize = Math.min(TRAINING_SAMPLE_COUNT, Math.max(0, shuffled.length - HELD_OUT_SAMPLE_COUNT));
  return {
    train: shuffled.slice(0, trainSize),
    test: shuffled.slice(trainSize, trainSize + HELD_OUT_SAMPLE_COUNT)
  };
}

export function fitStandardizer(samples) {
  if (!Array.isArray(samples) || samples.length === 0) throw new TypeError('Standardizer samples are required.');
  const featureCount = samples[0]?.features.length || FEATURE_NAMES.length;
  const means = Array.from({ length: featureCount }, (_, feature) => {
    return samples.reduce((total, sample) => total + sample.features[feature], 0) / samples.length;
  });
  const standardDeviations = Array.from({ length: featureCount }, (_, feature) => {
    const variance = samples.reduce((total, sample) => total + (sample.features[feature] - means[feature]) ** 2, 0) / samples.length;
    return Math.sqrt(variance) || 1;
  });
  return { means, standardDeviations, stds: standardDeviations };
}

export function standardizeFeatures(features, standardizer) {
  return features.map((value, index) => (value - standardizer.means[index]) / standardizer.standardDeviations[index]);
}

export function softmax(scores) {
  const maximum = Math.max(...scores);
  const exponentials = scores.map((score) => Math.exp(score - maximum));
  const total = exponentials.reduce((sum, value) => sum + value, 0);
  return exponentials.map((value) => value / total);
}

export function predictProbabilities(model, features) {
  const values = Array.isArray(features) ? features : features.features || createFeatureVector(features);
  const standardized = standardizeFeatures(values, model);
  const input = [1, ...standardized];
  const scores = Array.from({ length: ML_CLASSES.length }, (_, classIndex) => {
    return input.reduce((total, value, featureIndex) => total + value * model.weights[featureIndex][classIndex], 0);
  });
  return softmax(scores);
}

export function trainSoftmaxRegression(samples, {
  epochs = 220,
  learningRate = 0.18,
  l2 = 0.0008
} = {}) {
  if (!Array.isArray(samples) || samples.length === 0) throw new TypeError('Training samples are required.');
  const standardizer = fitStandardizer(samples);
  const featureCount = samples[0].features.length;
  const weights = Array.from({ length: featureCount + 1 }, () => Array.from({ length: ML_CLASSES.length }, () => 0));
  const rate = Math.max(0.0001, Number(learningRate) || 0.18);
  const penalty = Math.max(0, Number(l2) || 0);
  const epochCount = Math.max(1, Math.floor(Number(epochs) || 220));
  for (let epoch = 0; epoch < epochCount; epoch += 1) {
    const gradients = Array.from({ length: featureCount + 1 }, () => Array.from({ length: ML_CLASSES.length }, () => 0));
    samples.forEach((sample) => {
      const input = [1, ...standardizeFeatures(sample.features, standardizer)];
      const probabilities = predictProbabilities({ ...standardizer, weights }, sample.features);
      for (let classIndex = 0; classIndex < ML_CLASSES.length; classIndex += 1) {
        const error = probabilities[classIndex] - (sample.label === classIndex ? 1 : 0);
        for (let featureIndex = 0; featureIndex < input.length; featureIndex += 1) {
          gradients[featureIndex][classIndex] += error * input[featureIndex];
        }
      }
    });
    const epochRate = rate / (1 + epoch * 0.002);
    for (let featureIndex = 0; featureIndex < weights.length; featureIndex += 1) {
      for (let classIndex = 0; classIndex < ML_CLASSES.length; classIndex += 1) {
        const regularization = featureIndex === 0 ? 0 : penalty * weights[featureIndex][classIndex];
        weights[featureIndex][classIndex] -= epochRate * (gradients[featureIndex][classIndex] / samples.length + regularization);
      }
    }
  }
  return {
    ...standardizer,
    weights,
    featureNames: FEATURE_NAMES,
    classes: ML_CLASSES,
    epochs: epochCount,
    learningRate: rate,
    l2: penalty,
    trainingSamples: samples.length,
    algorithm: 'softmax multinomial logistic regression'
  };
}

export function predictActivitySafety(model, observation) {
  const probabilities = predictProbabilities(model, observation.features || createFeatureVector(observation));
  let classIndex = 0;
  for (let index = 1; index < probabilities.length; index += 1) {
    if (probabilities[index] > probabilities[classIndex]) classIndex = index;
  }
  return {
    classIndex,
    classId: ML_CLASSES[classIndex].id,
    classLabel: ML_CLASSES[classIndex].label,
    label: ML_CLASSES[classIndex].label,
    probabilities,
    confidence: probabilities[classIndex]
  };
}

export function naiveBaselineClass(observation) {
  const aqi = calculateAQI({
    pm25: observation.pm25,
    pm10: observation.pm10,
    ozonePpb: observation.ozonePpb ?? observation.ozone
  }).aqi;
  if (aqi <= 50) return 0;
  if (aqi <= 100) return 1;
  if (aqi <= 150) return 2;
  return 3;
}

export const naiveSingleThresholdBaseline = naiveBaselineClass;

function oneHot(classIndex) {
  return ML_CLASSES.map((_, index) => index === classIndex ? 1 : 0);
}

export function classificationMetrics(samples, probabilityForSample) {
  const confusionMatrix = Array.from({ length: ML_CLASSES.length }, () => Array.from({ length: ML_CLASSES.length }, () => 0));
  let correct = 0;
  let brierTotal = 0;
  samples.forEach((sample) => {
    const probabilities = probabilityForSample(sample);
    let predicted = 0;
    for (let index = 1; index < probabilities.length; index += 1) {
      if (probabilities[index] > probabilities[predicted]) predicted = index;
    }
    const actual = sample.label;
    confusionMatrix[actual][predicted] += 1;
    if (predicted === actual) correct += 1;
    brierTotal += probabilities.reduce((total, probability, index) => total + (probability - (index === actual ? 1 : 0)) ** 2, 0);
  });
  const perClass = ML_CLASSES.map((classInfo, classIndex) => {
    const truePositive = confusionMatrix[classIndex][classIndex];
    const predictedCount = confusionMatrix.reduce((total, row) => total + row[classIndex], 0);
    const actualCount = confusionMatrix[classIndex].reduce((total, value) => total + value, 0);
    const precision = predictedCount > 0 ? truePositive / predictedCount : 0;
    const recall = actualCount > 0 ? truePositive / actualCount : 0;
    const f1 = precision + recall > 0 ? 2 * precision * recall / (precision + recall) : 0;
    return { ...classInfo, precision, recall, f1, support: actualCount };
  });
  const count = samples.length || 1;
  return {
    sampleCount: samples.length,
    accuracy: correct / count,
    macroF1: perClass.reduce((total, item) => total + item.f1, 0) / ML_CLASSES.length,
    brierScore: brierTotal / count,
    confusionMatrix,
    perClass
  };
}

export function evaluateModel(model, samples) {
  return classificationMetrics(samples, (sample) => predictProbabilities(model, sample.features));
}

export function evaluateBaseline(samples) {
  return classificationMetrics(samples, (sample) => oneHot(naiveBaselineClass(sample)));
}

export function runMLValidation({
  seed = DEFAULT_ML_SEED,
  epochs = 220,
  learningRate = 0.18,
  l2 = 0.0008
} = {}) {
  const cohort = generateSyntheticCohort({ seed });
  const { train, test } = splitCohort(cohort, seed);
  const model = trainSoftmaxRegression(train, { epochs, learningRate, l2 });
  const metrics = evaluateModel(model, test);
  const baseline = evaluateBaseline(test);
  const trainMetrics = evaluateModel(model, train);
  return {
    seed,
    synthetic: true,
    algorithm: 'softmax multinomial logistic regression',
    trainingCount: train.length,
    heldOutCount: test.length,
    trainSize: train.length,
    testSize: test.length,
    heldOutSize: test.length,
    featureNames: FEATURE_NAMES,
    classes: ML_CLASSES,
    model,
    metrics,
    validationMetrics: metrics,
    heldOutMetrics: metrics,
    trainMetrics,
    baseline,
    baselineMetrics: baseline,
    advantage: {
      accuracy: metrics.accuracy - baseline.accuracy,
      macroF1: metrics.macroF1 - baseline.macroF1,
      brierScore: baseline.brierScore - metrics.brierScore
    },
    calibrationNote: 'Brier score is the mean squared probability error across all four classes on the held-out synthetic cohort. It measures this synthetic task only, not clinical calibration.',
    limitations: [
      'All 640 observations are synthetic school-hour records generated from the four curated campus curves.',
      'Labels are transparent educational rules, not diagnoses or validated medical outcomes.',
      'The model is decision support for a demonstration and is not medical advice.',
      'Real deployment would require local approval, real-world validation, and school health review.'
    ]
  };
}

let cachedValidation = null;

export function getCachedMLValidation() {
  if (!cachedValidation) cachedValidation = runMLValidation();
  return cachedValidation;
}

export const validateOnDevice = runMLValidation;
export const trainModel = trainSoftmaxRegression;
