# BreezeBell Devpost Submission Pack

## Project identity

- Project: BreezeBell
- Event: unihacks
- Track: Clean Air
- Format: offline-first static PWA with zero backend and zero npm dependencies
- Repository state: local `main` branch only. No push, deployment, or contest submission is performed by this pack.
- Data classification: 100% synthetic campus profiles and aggregate classroom cohorts

Before any submission, the student entrant must review the official unihacks rules, eligibility terms, originality requirements, and AI disclosure requirements. This repository is an implementation artifact, not a claim of eligibility or endorsement.

## One-sentence pitch

BreezeBell turns polluted-air uncertainty into an inspectable school-day decision by combining EPA AQI math, pediatric inhaled dose, indoor filtration physics, bell-schedule optimization, and held-out on-device validation.

## Problem

The brief cites UNICEF's finding that over 90% of children worldwide breathe air exceeding WHO pollution guidelines. School staff often see one raw AQI number and still must decide whether recess, PE, or sports should proceed, move indoors, or change intensity.

BreezeBell answers with a transparent chain:

```text
Outdoor pollutant curve -> indoor mass balance -> child ventilation -> inhaled dose -> schedule action
```

The app also shows when the answer is Go Full Outdoor. Its clean-air baseline changes zero schedule slots rather than manufacturing a restriction.

## Judge walkthrough

1. Open Wildfire Smoke Morning. Compare the default and optimized schedules. The measured PM2.5 dose falls from 202.698 ug to 69.426 ug per synthetic reference student, a 65.75% reduction. Vigorous PE moves to 14:00 and 14:30.
2. Open the Filtration and Activity Lab. Select MERV-13 and two Corsi-Rosenthal boxes. Inspect CADR, steady-state indoor PM2.5, I/O ratio, exponential 50% clearing time, and exact inhaled dose saved.
3. Open Urban Highway Ozone Afternoon. The optimizer moves vigorous sports to 08:30 and 09:00 before the 88 ppb ozone peak at 15:00. Measured ozone dose falls by 31.71%.
4. Open On-device Activity-safety Validation. Read the 480-training and 160-held-out split, accuracy, macro-F1, Brier score, confusion matrix, per-class results, and naive AQI baseline comparison.

The interface also provides a clean baseline, a clickable four-zone campus map, a 24-hour dual-curve chart, dark mode, reduced-motion support, and English and Spanish action cards.

## Technical evidence

### EPA AQI engine

`src/engine/aqi.js` implements piecewise-linear EPA calculations with concentration truncation before interpolation. PM2.5 uses the 2024 revised rows 0.0-9.0, 9.1-35.4, 35.5-55.4, 55.5-125.4, 125.5-225.4, and 225.5-325.4 ug/m3. PM10 and 8-hour ozone use their respective EPA rows. The engine reports the dominant pollutant, six text-labeled category badges, and WHO 24-hour exceedance ratios of PM2.5/15 and PM10/45 ug/m3.

### Pediatric dose and filtration

`src/engine/exposure.js` uses explicit synthetic reference weights and minute ventilation for Ages 5-8, Ages 9-12, and Ages 13-17 across four activity tiers. Vigorous PE/Sports multiplies resting ventilation by 5.2. Dose is calculated as concentration times ventilation times duration divided by 1000, with ug/kg also reported.

The indoor solver implements:

```text
C_ss = P * ACH * C_out / (ACH + k_d + CADR/V)
C(t) = C_ss + (C_0 - C_ss) * exp(-(ACH + k_d + CADR/V) * t)
```

It models infiltration, ACH, deposition, HVAC filtration, room volume, and zero to four portable units. Corsi-Rosenthal boxes use 300 m3/h CADR and HEPA units use 250 m3/h in this educational model. MERV efficiencies are stated assumptions rather than universal rating claims.

### Schedule optimizer

`src/engine/scheduler.js` samples 48 half-hour points across 24 hours and evaluates 20 school-day slots from 07:00 to 17:00. It compares the default bell schedule with deterministic block reordering and filtered-zone alternatives. Every slot reports PM2.5, PM10, and ozone dose in ug per student.

### On-device classifier

`src/engine/ml-model.js` uses mulberry32 seed `0xBEEB311`, 480 training observations, and 160 held-out observations. The model is softmax multinomial logistic regression trained in the browser or Node with no external ML service. The baseline is a naive single-threshold AQI rule. All observations and labels are synthetic and transparent.

## Measured preset results

These values come directly from `npm run measure`. Dose units are ug per synthetic reference student for the school day, using Ages 9-12. Values are rounded for display. Optimized results include the preset's schedule and filtration strategy.

| Preset | Default PM2.5 | Optimized PM2.5 | PM2.5 reduction | Default ozone | Optimized ozone | Ozone reduction | PM10 reduction | Total reduction |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Wildfire Smoke Morning | 202.698 ug | 69.426 ug | 133.272 ug (65.75%) | 627.398 ug | 525.350 ug | 102.048 ug (16.27%) | 61.79% | 38.15% |
| Urban Highway Ozone Afternoon | 99.540 ug | 69.057 ug | 30.483 ug (30.62%) | 890.975 ug | 608.474 ug | 282.501 ug (31.71%) | 20.83% | 29.88% |
| Arid Wind-Dust Recess Alert | 245.304 ug | 56.694 ug | 188.610 ug (76.89%) | 610.258 ug | 412.469 ug | 197.789 ug (32.41%) | 79.95% | 63.71% |
| Crisp Clean Air Baseline | 34.846 ug | 34.846 ug | 0.000 ug (0.00%) | 365.735 ug | 365.735 ug | 0.000 ug (0.00%) | 0.00% | 0.00% |

Additional measured PM10 doses:

| Preset | Default PM10 dose | Optimized PM10 dose | PM10 saved |
| --- | ---: | ---: | ---: |
| Wildfire Smoke Morning | 343.962 ug | 131.431 ug | 212.531 ug (61.79%) |
| Urban Highway Ozone Afternoon | 187.956 ug | 148.813 ug | 39.143 ug (20.83%) |
| Arid Wind-Dust Recess Alert | 977.175 ug | 195.895 ug | 781.280 ug (79.95%) |
| Crisp Clean Air Baseline | 77.436 ug | 77.436 ug | 0.000 ug (0.00%) |

## Held-out validation results

| Metric | BreezeBell model | Naive AQI baseline | Advantage |
| --- | ---: | ---: | ---: |
| Accuracy | 0.925000 | 0.543750 | +0.381250 |
| Macro-F1 | 0.860673 | 0.518461 | +0.342211 |
| Brier score, lower is better | 0.118636 | 0.912500 | 0.793864 improvement |

Confusion matrix, with actual classes as rows and predicted classes as columns:

| Actual / predicted | Go Full Outdoor | Shorten & Reduce Intensity | Move to Filtered Indoor | Indoor + Asthma Action Alert |
| --- | ---: | ---: | ---: | ---: |
| Go Full Outdoor | 85 | 3 | 0 | 0 |
| Shorten & Reduce Intensity | 6 | 42 | 0 | 0 |
| Move to Filtered Indoor | 0 | 0 | 18 | 0 |
| Indoor + Asthma Action Alert | 0 | 0 | 3 | 3 |

Per-class F1 and support:

| Class | F1 | Held-out support |
| --- | ---: | ---: |
| Go Full Outdoor | 0.949721 | 88 |
| Shorten & Reduce Intensity | 0.903226 | 48 |
| Move to Filtered Indoor | 0.923077 | 18 |
| Indoor + Asthma Action Alert | 0.666667 | 6 |

Brier score is the mean squared probability error across all four classes on this synthetic held-out cohort. It is not a clinical calibration claim. The alert class has only six held-out examples, so its F1 and recall must be interpreted cautiously.

## Export evidence

- `breezebell-<scenario>-action-en.txt` or `breezebell-<scenario>-action-es.txt`: plain-language Teacher & Parent Action Card.
- `breezebell-<scenario>-audit.json`: schedule, assumptions, dose reductions, and validation summary.
- `breezebell-<scenario>-hourly-dose.csv`: ten hourly rows for each of the default and optimized schedules.
- `buildDetailedCsvDoseLog`: 40 half-hour rows for a more granular audit.

Every export is generated locally with a Blob. The app has no runtime CDN, external font, analytics, backend, or external network dependency.

## Verification evidence

- `npm test`: 328 deterministic Node tests, all passing.
- `npm run check`: static syntax, named-import, dependency, privacy, punctuation, license, PWA, and determinism gates.
- `npm run measure`: reproducible preset and held-out tables used in this pack.
- Browser verification covered desktop and 390px layouts, scenario controls, lab input, map selection, theme toggle, all four walkthrough steps, Spanish copy, and all three download buttons.

## Research sources

- US EPA, 2024 revised PM2.5 AQI breakpoints.
- US EPA AQI Technical Assistance Document and PM10 and 8-hour ozone breakpoint tables.
- WHO Global Air Quality Guidelines 2021, including 24-hour PM2.5 and PM10 values.
- UNICEF clean-air and children's environmental-health problem framing, used as inspiration only.

No formal partnership, coordination, certification, or endorsement by UNICEF, EPA, WHO, unihacks, or any school is claimed.

## Privacy and safety

All campus profiles, curves, zones, and cohort observations are synthetic. No real child names, records, images, school identifiers, city or state identifiers, or personal schedules are included. The app does not collect or transmit data.

BreezeBell is an educational decision-support tool, not medical advice. Real activity decisions require current local conditions, school health plans, trained staff, and applicable emergency guidance.

## Limitations

- Single-zone well-mixed indoor physics cannot represent every real room.
- Reference ventilation and filter efficiencies are assumptions, not individual prescriptions or universal device ratings.
- Synthetic rule labels and synthetic held-out metrics do not establish real-world clinical or operational accuracy.
- The optimizer is a deterministic decision aid, not an automatic bell-system controller.
- Real deployment requires local validation, accessibility review, school health approval, and ongoing monitoring.

## AI assistance disclosure

AI assistance was used in the implementation of this repository. Mistral Vibe helped generate the application code, tests, measurement scripts, and documentation. The student entrant must review, understand, adapt, and be able to defend all code and submission text and must follow the official unihacks originality and AI rules. No real child data was used.

## License

MIT License. Copyright 2026 draarivpatel-ui. See `LICENSE`.
