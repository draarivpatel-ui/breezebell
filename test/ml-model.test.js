import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ML_SEED,
  FEATURE_NAMES,
  HELD_OUT_SAMPLE_COUNT,
  ML_CLASSES,
  SYNTHETIC_SAMPLE_COUNT,
  TRAINING_SAMPLE_COUNT,
  classificationMetrics,
  createFeatureVector,
  evaluateBaseline,
  evaluateModel,
  fitStandardizer,
  generateSyntheticCohort,
  getCachedMLValidation,
  labelForObservation,
  naiveBaselineClass,
  predictActivitySafety,
  predictProbabilities,
  runMLValidation,
  softmax,
  splitCohort,
  standardizeFeatures,
  trainSoftmaxRegression
} from '../src/engine/ml-model.js';

const validation = runMLValidation();
const cohort = generateSyntheticCohort();
const split = splitCohort(cohort, DEFAULT_ML_SEED);

test('synthetic cohort has exactly 640 observations', () => {
  assert.equal(cohort.length, SYNTHETIC_SAMPLE_COUNT);
  assert.equal(SYNTHETIC_SAMPLE_COUNT, 640);
});

test('training split has exactly 480 observations', () => {
  assert.equal(split.train.length, TRAINING_SAMPLE_COUNT);
  assert.equal(validation.trainingCount, 480);
});

test('held-out split has exactly 160 observations', () => {
  assert.equal(split.test.length, HELD_OUT_SAMPLE_COUNT);
  assert.equal(validation.heldOutCount, 160);
});

test('training and held-out IDs are disjoint', () => {
  const trainIds = new Set(split.train.map((sample) => sample.id));
  assert.ok(split.test.every((sample) => !trainIds.has(sample.id)));
});

test('every observation is marked synthetic', () => {
  assert.ok(cohort.every((sample) => sample.synthetic === true));
});

test('synthetic IDs are unique', () => {
  assert.equal(new Set(cohort.map((sample) => sample.id)).size, cohort.length);
});

test('feature names match every feature vector', () => {
  assert.ok(cohort.every((sample) => sample.features.length === FEATURE_NAMES.length));
});

test('all synthetic features are finite', () => {
  assert.ok(cohort.every((sample) => sample.features.every((value) => Number.isFinite(value))));
});

test('all four classes occur in the cohort', () => {
  assert.deepEqual([...new Set(cohort.map((sample) => sample.label))].sort(), [0, 1, 2, 3]);
});

test('class labels are in the valid range', () => {
  assert.ok(cohort.every((sample) => sample.label >= 0 && sample.label < ML_CLASSES.length));
});

test('cohort generation is deterministic', () => {
  assert.deepEqual(generateSyntheticCohort(), cohort);
});

test('a different seed changes the synthetic cohort', () => {
  assert.notDeepEqual(generateSyntheticCohort({ seed: DEFAULT_ML_SEED + 1 }), cohort);
});

test('feature vector marks outdoor zones', () => {
  const features = createFeatureVector({ zone: 'outdoor-blacktop', pm25: 10, pm10: 20, ozonePpb: 30 });
  assert.equal(features[4], 1);
});

test('feature vector marks indoor zones', () => {
  const features = createFeatureVector({ zone: 'hepa-classroom', pm25: 10, pm10: 20, ozonePpb: 30, ioRatio: 0.4 });
  assert.equal(features[4], 0);
  assert.equal(features[5], 0.4);
});

test('clean observation receives Go Full Outdoor label', () => {
  assert.equal(labelForObservation({ zone: 'outdoor-blacktop', pm25: 5.4, pm10: 12, ozonePpb: 28, activity: 'Active Playground', sensitiveCohortShare: 0.2 }), 0);
});

test('elevated observation receives Shorten label', () => {
  assert.equal(labelForObservation({ zone: 'outdoor-blacktop', pm25: 20, pm10: 20, ozonePpb: 30, activity: 'Walking/Light Recess', sensitiveCohortShare: 0.2 }), 1);
});

test('moderate observation receives Filtered Indoor label', () => {
  assert.equal(labelForObservation({ zone: 'outdoor-blacktop', pm25: 40, pm10: 20, ozonePpb: 30, activity: 'Walking/Light Recess', sensitiveCohortShare: 0.2 }), 2);
});

test('severe sensitive observation receives Action Alert label', () => {
  assert.equal(labelForObservation({ zone: 'outdoor-blacktop', pm25: 80, pm10: 20, ozonePpb: 30, activity: 'Active Playground', sensitiveCohortShare: 0.9 }), 3);
});

test('softmax probabilities sum to one', () => {
  const probabilities = softmax([1, 2, 3, 4]);
  assert.ok(Math.abs(probabilities.reduce((sum, value) => sum + value, 0) - 1) < 1e-12);
});

test('softmax remains stable for large scores', () => {
  const probabilities = softmax([1000, 1001, 999, 1000]);
  assert.ok(probabilities.every((value) => Number.isFinite(value)));
  assert.ok(Math.abs(probabilities.reduce((sum, value) => sum + value, 0) - 1) < 1e-12);
});

test('standardizer centers training features', () => {
  const standardizer = fitStandardizer(split.train);
  const standardized = standardizeFeatures(split.train[0].features, standardizer);
  assert.equal(standardized.length, FEATURE_NAMES.length);
  assert.ok(standardized.every((value) => Number.isFinite(value)));
});

test('standardizer returns unit scale for constant features', () => {
  const samples = [
    { features: [2, 4] },
    { features: [2, 4] }
  ];
  const standardizer = fitStandardizer(samples);
  assert.deepEqual(standardizer.standardDeviations, [1, 1]);
});

test('trained model has one bias row and four class columns', () => {
  assert.equal(validation.model.weights.length, FEATURE_NAMES.length + 1);
  assert.ok(validation.model.weights.every((row) => row.length === ML_CLASSES.length));
});

test('model probabilities sum to one on held-out samples', () => {
  for (const sample of split.test.slice(0, 12)) {
    const probabilities = predictProbabilities(validation.model, sample.features);
    assert.ok(Math.abs(probabilities.reduce((sum, value) => sum + value, 0) - 1) < 1e-9);
  }
});

test('prediction returns a valid class and confidence', () => {
  const prediction = predictActivitySafety(validation.model, split.test[0]);
  assert.ok(prediction.classIndex >= 0 && prediction.classIndex < 4);
  assert.equal(prediction.classLabel, ML_CLASSES[prediction.classIndex].label);
  assert.ok(prediction.confidence > 0 && prediction.confidence <= 1);
});

test('held-out confusion matrix accounts for all 160 samples', () => {
  const total = validation.metrics.confusionMatrix.flat().reduce((sum, value) => sum + value, 0);
  assert.equal(total, 160);
});

test('held-out confusion matrix is four by four', () => {
  assert.equal(validation.metrics.confusionMatrix.length, 4);
  assert.ok(validation.metrics.confusionMatrix.every((row) => row.length === 4));
});

test('held-out accuracy is between zero and one', () => {
  assert.ok(validation.metrics.accuracy >= 0 && validation.metrics.accuracy <= 1);
});

test('held-out macro-F1 is between zero and one', () => {
  assert.ok(validation.metrics.macroF1 >= 0 && validation.metrics.macroF1 <= 1);
});

test('held-out Brier score is non-negative', () => {
  assert.ok(validation.metrics.brierScore >= 0);
});

test('held-out accuracy is strong on the synthetic task', () => {
  assert.ok(validation.metrics.accuracy > 0.85);
});

test('held-out macro-F1 covers every class reasonably', () => {
  assert.ok(validation.metrics.macroF1 > 0.75);
});

test('model predicts the rare action alert class', () => {
  const predictedAlerts = validation.metrics.confusionMatrix.reduce((total, row) => total + row[3], 0);
  assert.ok(predictedAlerts > 0);
});

test('baseline confusion matrix also accounts for all samples', () => {
  assert.equal(validation.baseline.confusionMatrix.flat().reduce((sum, value) => sum + value, 0), 160);
});

test('model accuracy beats the naive AQI baseline', () => {
  assert.ok(validation.metrics.accuracy > validation.baseline.accuracy);
  assert.ok(validation.advantage.accuracy > 0);
});

test('model macro-F1 beats the naive AQI baseline', () => {
  assert.ok(validation.metrics.macroF1 > validation.baseline.macroF1);
  assert.ok(validation.advantage.macroF1 > 0);
});

test('model Brier score beats the naive AQI baseline', () => {
  assert.ok(validation.metrics.brierScore < validation.baseline.brierScore);
  assert.ok(validation.advantage.brierScore > 0);
});

test('baseline uses a single AQI threshold rule', () => {
  assert.equal(naiveBaselineClass({ pm25: 5.4, pm10: 12, ozonePpb: 28 }), 0);
  assert.equal(naiveBaselineClass({ pm25: 98, pm10: 148, ozonePpb: 30 }), 3);
});

test('evaluateModel returns the same metric shape as validation', () => {
  const metrics = evaluateModel(validation.model, split.test);
  assert.deepEqual(metrics, validation.metrics);
});

test('evaluateBaseline returns four class rows', () => {
  const metrics = evaluateBaseline(split.test);
  assert.equal(metrics.perClass.length, 4);
});

test('classification metrics handles a tiny known example', () => {
  const samples = [{ label: 0 }, { label: 1 }];
  const metrics = classificationMetrics(samples, (sample) => sample.label === 0 ? [1, 0, 0, 0] : [0, 1, 0, 0]);
  assert.equal(metrics.accuracy, 1);
  assert.equal(metrics.macroF1, 0.5);
  assert.equal(metrics.brierScore, 0);
});

test('training rejects an empty cohort', () => {
  assert.throws(() => trainSoftmaxRegression([]), TypeError);
});

test('validation reports its algorithm and seed', () => {
  assert.equal(validation.algorithm, 'softmax multinomial logistic regression');
  assert.equal(validation.seed, DEFAULT_ML_SEED);
});

test('validation includes a calibration note', () => {
  assert.match(validation.calibrationNote, /Brier score/);
  assert.match(validation.calibrationNote, /synthetic/);
});

test('validation limitations prohibit a medical claim', () => {
  assert.ok(validation.limitations.some((item) => item.includes('not medical advice')));
  assert.ok(validation.limitations.some((item) => item.includes('synthetic')));
});

test('cached validation returns the same deterministic object', () => {
  assert.strictEqual(getCachedMLValidation(), getCachedMLValidation());
});

test('full validation is repeatable', () => {
  const repeated = runMLValidation();
  assert.deepEqual(repeated.metrics, validation.metrics);
  assert.deepEqual(repeated.baseline, validation.baseline);
});

test('training metrics are reported separately', () => {
  assert.equal(validation.trainMetrics.sampleCount, 480);
  assert.ok(validation.trainMetrics.accuracy >= validation.metrics.accuracy);
});
