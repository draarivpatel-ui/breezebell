import { SCENARIOS, getDayCurve, runPreset } from '../src/engine/scheduler.js';
import { runMLValidation } from '../src/engine/ml-model.js';

const round = (value, places = 6) => {
  const factor = 10 ** places;
  return Math.round((Number(value) + Number.EPSILON) * factor) / factor;
};

const presets = SCENARIOS.map((scenario) => {
  const result = runPreset(scenario.id);
  const curve = getDayCurve(scenario.id);
  const peSlots = result.optimizedSchedule.filter((slot) => slot.activity === 'Vigorous PE/Sports');
  return {
    id: scenario.id,
    name: scenario.name,
    synthetic: true,
    peaks: {
      pm25UgM3: Math.max(...curve.map((point) => point.pm25)),
      pm10UgM3: Math.max(...curve.map((point) => point.pm10)),
      ozonePpb: Math.max(...curve.map((point) => point.ozonePpb))
    },
    default: {
      pm25DoseUg: round(result.defaultEvaluation.pm25DoseUg),
      pm10DoseUg: round(result.defaultEvaluation.pm10DoseUg),
      ozoneDoseUg: round(result.defaultEvaluation.ozoneDoseUg),
      totalDoseUg: round(result.defaultEvaluation.totalDoseUg),
      outdoorMinutes: result.defaultEvaluation.outdoorMinutes
    },
    optimized: {
      pm25DoseUg: round(result.optimizedEvaluation.pm25DoseUg),
      pm10DoseUg: round(result.optimizedEvaluation.pm10DoseUg),
      ozoneDoseUg: round(result.optimizedEvaluation.ozoneDoseUg),
      totalDoseUg: round(result.optimizedEvaluation.totalDoseUg),
      outdoorMinutes: result.optimizedEvaluation.outdoorMinutes
    },
    reduction: {
      pm25Ug: round(result.reduction.pm25Ug),
      pm25Percent: round(result.reduction.pm25Percent),
      pm10Ug: round(result.reduction.pm10Ug),
      pm10Percent: round(result.reduction.pm10Percent),
      ozoneUg: round(result.reduction.ozoneUg),
      ozonePercent: round(result.reduction.ozonePercent),
      totalUg: round(result.reduction.totalUg),
      totalPercent: round(result.reduction.totalPercent)
    },
    changedSlots: result.changedSlots,
    optimizedFiltration: result.optimizedOptions,
    optimizedPEWindow: peSlots.map((slot) => slot.time).join(', '),
    strategy: result.strategy
  };
});

const validation = runMLValidation();
const ml = {
  algorithm: validation.algorithm,
  seed: validation.seed,
  trainingCount: validation.trainingCount,
  heldOutCount: validation.heldOutCount,
  metrics: {
    accuracy: round(validation.metrics.accuracy),
    macroF1: round(validation.metrics.macroF1),
    brierScore: round(validation.metrics.brierScore),
    confusionMatrix: validation.metrics.confusionMatrix,
    perClass: validation.metrics.perClass.map((item) => ({
      label: item.label,
      precision: round(item.precision),
      recall: round(item.recall),
      f1: round(item.f1),
      support: item.support
    }))
  },
  baseline: {
    accuracy: round(validation.baseline.accuracy),
    macroF1: round(validation.baseline.macroF1),
    brierScore: round(validation.baseline.brierScore),
    confusionMatrix: validation.baseline.confusionMatrix
  },
  advantage: {
    accuracy: round(validation.advantage.accuracy),
    macroF1: round(validation.advantage.macroF1),
    brierScore: round(validation.advantage.brierScore)
  },
  calibrationNote: validation.calibrationNote,
  limitations: validation.limitations
};

const summary = {
  app: 'BreezeBell',
  deterministic: true,
  units: {
    dose: 'ug per student per school day',
    pm25: 'ug/m3',
    pm10: 'ug/m3',
    ozone: 'ppb'
  },
  presets,
  ml
};

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(summary, null, 2));
} else {
  console.log('BreezeBell deterministic measurements');
  console.log('Dose units: ug per student per school day. Values are rounded for display.');
  console.log('');
  console.log('Preset | Default PM2.5 | Optimized PM2.5 | PM2.5 saved | PM2.5 saved % | Default O3 | Optimized O3 | O3 saved %');
  for (const preset of presets) {
    console.log([
      preset.id,
      preset.default.pm25DoseUg.toFixed(3),
      preset.optimized.pm25DoseUg.toFixed(3),
      preset.reduction.pm25Ug.toFixed(3),
      preset.reduction.pm25Percent.toFixed(2),
      preset.default.ozoneDoseUg.toFixed(3),
      preset.optimized.ozoneDoseUg.toFixed(3),
      preset.reduction.ozonePercent.toFixed(2)
    ].join(' | '));
  }
  console.log('');
  console.log('Preset | Default PM10 | Optimized PM10 | PM10 saved % | Changed slots | Optimized PE window');
  for (const preset of presets) {
    console.log([
      preset.id,
      preset.default.pm10DoseUg.toFixed(3),
      preset.optimized.pm10DoseUg.toFixed(3),
      preset.reduction.pm10Percent.toFixed(2),
      preset.changedSlots,
      preset.optimizedPEWindow
    ].join(' | '));
  }
  console.log('');
  console.log('ML held-out metrics');
  console.log('Training observations: ' + ml.trainingCount + ' / held-out observations: ' + ml.heldOutCount);
  console.log('Accuracy: ' + ml.metrics.accuracy.toFixed(6));
  console.log('Macro-F1: ' + ml.metrics.macroF1.toFixed(6));
  console.log('Brier score: ' + ml.metrics.brierScore.toFixed(6));
  console.log('Baseline accuracy: ' + ml.baseline.accuracy.toFixed(6));
  console.log('Baseline macro-F1: ' + ml.baseline.macroF1.toFixed(6));
  console.log('Baseline Brier score: ' + ml.baseline.brierScore.toFixed(6));
  console.log('Accuracy advantage: ' + ml.advantage.accuracy.toFixed(6));
  console.log('Macro-F1 advantage: ' + ml.advantage.macroF1.toFixed(6));
  console.log('Brier advantage: ' + ml.advantage.brierScore.toFixed(6));
  console.log('Confusion matrix: ' + JSON.stringify(ml.metrics.confusionMatrix));
  console.log('');
  console.log('Run with --json for the complete measured audit summary.');
}
