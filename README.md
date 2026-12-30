# BreezeBell

BreezeBell is an original, offline-first clean air decision studio for synthetic school campuses. It helps a school nurse, PE teacher, coach, or family move beyond a single AQI number and inspect the schedule, filtration, ventilation, and inhaled-dose reasoning behind an activity decision.

It is a static PWA with zero npm dependencies, zero build step, zero backend, and no external runtime assets or network calls. All campus profiles and classroom cohorts are synthetic. It is educational decision support, not medical advice.

Live app: https://aariv.xyz/breezebell/

## Quick start

Run a local static server from this directory:

```sh
python3 -m http.server 54237 --bind 127.0.0.1
```

Open the local address printed by the server, then load `index.html`. After the first same-origin visit, `sw.js` caches the application shell for offline reloads. No install or build command is needed.

```sh
npm test
npm run check
npm run measure
npm run measure -- --json
```

## The problem

The World Health Organization (2018) reports that over 90% of children under 15 worldwide breathe air exceeding WHO pollution guidelines. A raw AQI value does not answer practical questions such as whether kindergarten recess is safe at 10:15, whether soccer should move to a filtered gym, or how much two DIY box-fan filters reduce a classroom dose.

BreezeBell makes those assumptions visible. It combines EPA AQI calculations, child-specific minute ventilation, a single-zone indoor mass balance, a 30-minute school schedule, and an on-device classifier. Every demonstration uses synthetic data and aggregate cohort assumptions only.

## Repository map

- `index.html`, `styles.css`, `src/app.js`: responsive dashboard, SVG campus map, dual-curve chart, lab controls, guided tour, and exports.
- `src/engine/aqi.js`: EPA breakpoints, truncation, dominant pollutant, categories, and WHO ratios.
- `src/engine/exposure.js`: pediatric ventilation, inhaled dose, CADR, steady-state and exponential indoor physics.
- `src/engine/scheduler.js`: four diurnal campus curves, 24-hour samples, school blocks, dose accounting, and deterministic optimization.
- `src/engine/ml-model.js`: seeded synthetic cohort, softmax logistic regression, held-out metrics, and naive AQI baseline.
- `src/engine/exports.js`: English and Spanish action cards, JSON audit bundle, hourly CSV, and detailed CSV.
- `scripts/check.mjs`: independent static quality gates.
- `scripts/measure.mjs`: reproducible measured tables and JSON audit output.
- `test/`: 418 deterministic Node tests.
- `manifest.webmanifest`, `sw.js`, `icons/`: installable offline shell with cache prefix `breezebell-v6`.

## Clean air engine

### EPA AQI calculations

`src/engine/aqi.js` implements the piecewise-linear EPA formula:

```text
AQI = (I_high - I_low) / (C_high - C_low) * (C - C_low) + I_low
```

The result is rounded to the nearest integer after concentration truncation. PM2.5 is truncated to 0.1 ug/m3, PM10 to integer ug/m3, and 8-hour ozone to integer ppb. The dominant pollutant is the pollutant with the highest calculated AQI, with deterministic tie handling.

The 2024 revised PM2.5 table used by the app is:

| PM2.5 ug/m3 | AQI | Category |
| --- | --- | --- |
| 0.0-9.0 | 0-50 | Good |
| 9.1-35.4 | 51-100 | Moderate |
| 35.5-55.4 | 101-150 | Unhealthy for Sensitive Groups |
| 55.5-125.4 | 151-200 | Unhealthy |
| 125.5-225.4 | 201-300 | Very Unhealthy |
| 225.5-325.4 | 301-500 | Hazardous |

PM10 uses the EPA 0-54, 55-154, 155-254, 255-354, 355-424, and 425-604 ug/m3 rows. Eight-hour ozone uses 0-54, 55-70, 71-85, 86-105, 106-200, and 201-404 ppb rows. The six category badges always include text labels as well as color.

WHO 24-hour exceedance ratios are `PM2.5 / 15 ug/m3` and `PM10 / 45 ug/m3`, using the WHO 2021 air quality guideline values.

### Pediatric inhaled dose

The exposure engine provides three synthetic reference age bands: Ages 5-8, Ages 9-12, and Ages 13-17. Each has an explicit reference weight and resting ventilation. Activity tiers are Resting/Reading, Walking/Light Recess, Active Playground, and Vigorous PE/Sports.

```text
VE = resting VE * activity multiplier
Dose (ug) = concentration (ug/m3) * VE (L/min) * minutes / 1000
Dose per kg = Dose / reference weight
```

Vigorous PE/Sports uses a 5.2 multiplier over Resting/Reading. The interface shows both L/min and L/min/kg so the dose consequence of activity intensity is visible rather than hidden inside a category label. These are transparent reference assumptions, not individual medical prescriptions.

### Indoor filtration physics

The single-zone, well-mixed model uses:

```text
dC/dt = P * ACH * C_out - (ACH + k_d + CADR/V) * C_in
C_ss = P * ACH * C_out / (ACH + k_d + CADR/V)
C(t) = C_ss + (C_0 - C_ss) * exp(-(ACH + k_d + CADR/V) * t)
```

The app models infiltration penetration `P`, air exchange `ACH`, deposition `k_d`, HVAC recirculation flow and filter efficiency, room volume `V`, and zero to four portable cleaners. A Corsi-Rosenthal box is assigned 300 m3/h CADR and a HEPA unit 250 m3/h CADR for this educational model. MERV-8 and MERV-13 efficiencies are explicit assumptions, not a claim that a MERV label has one universal PM2.5 efficiency.

The lab reports steady-state indoor PM2.5, I/O ratio, total CADR, the exponential time to clear 50% after closing windows, and exact inhaled dose saved relative to the same room without filtration credit.

## Four measured synthetic presets

The following values are generated by `npm run measure`. Doses are estimated ug per synthetic reference student for the 07:00-17:00 school day, using Ages 9-12. Displayed values are rounded. The optimized column includes the preset's stated schedule and filtration strategy, so this is a combined decision comparison rather than a clinical trial.

| Preset | Default PM2.5 dose | Optimized PM2.5 dose | PM2.5 saved | Default ozone dose | Optimized ozone dose | Ozone saved | PM10 saved | Total dose saved |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Wildfire Smoke Morning | 202.698 ug | 69.426 ug | 133.272 ug (65.75%) | 627.398 ug | 525.350 ug | 102.048 ug (16.27%) | 61.79% | 38.15% |
| Urban Highway Ozone Afternoon | 99.540 ug | 69.057 ug | 30.483 ug (30.62%) | 890.975 ug | 608.474 ug | 282.501 ug (31.71%) | 20.83% | 29.88% |
| Arid Wind-Dust Recess Alert | 245.304 ug | 56.694 ug | 188.610 ug (76.89%) | 610.258 ug | 412.469 ug | 197.789 ug (32.41%) | 79.95% | 63.71% |
| Crisp Clean Air Baseline | 34.846 ug | 34.846 ug | 0.000 ug (0.00%) | 365.735 ug | 365.735 ug | 0.000 ug (0.00%) | 0.00% | 0.00% |

The wildfire preset moves vigorous PE to 14:00 and 14:30. The ozone preset moves it to 08:30 and 09:00. The dust preset uses MERV-13 plus two Corsi-Rosenthal boxes and moves PE to 14:00 and 14:30 in a filtered indoor zone. The clean preset changes zero slots and explicitly recommends Go Full Outdoor, demonstrating that the optimizer does not cry wolf.

The underlying curves include a wildfire PM2.5 peak of 98 ug/m3 clearing to 15 ug/m3 by 13:30, an ozone peak of 88 ppb at 15:00, a dust PM10 peak of 265 ug/m3 during the midday front, and a clean baseline of 5.4 ug/m3 PM2.5 with 28 ppb ozone all day.

## On-device validation

`src/engine/ml-model.js` generates 640 deterministic synthetic school-hour observations with mulberry32 seed `0xBEEB311`. It trains softmax multinomial logistic regression on 480 observations and evaluates on 160 held-out observations. Features include effective indoor concentrations, activity, zone, I/O ratio, filtration, age band, aggregate sensitive-cohort share, and EPA-threshold interactions. No real child records are used.

| Held-out metric | BreezeBell model | Naive single-threshold AQI baseline | Advantage |
| --- | ---: | ---: | ---: |
| Accuracy | 0.925000 | 0.543750 | +0.381250 |
| Macro-F1 | 0.860673 | 0.518461 | +0.342211 |
| Brier score, lower is better | 0.118636 | 0.912500 | 0.793864 improvement |

The held-out confusion matrix has actual classes as rows and predicted classes as columns:

| Actual / predicted | Go Full Outdoor | Shorten & Reduce Intensity | Move to Filtered Indoor | Indoor + Asthma Action Alert |
| --- | ---: | ---: | ---: | ---: |
| Go Full Outdoor | 85 | 3 | 0 | 0 |
| Shorten & Reduce Intensity | 6 | 42 | 0 | 0 |
| Move to Filtered Indoor | 0 | 0 | 18 | 0 |
| Indoor + Asthma Action Alert | 0 | 0 | 3 | 3 |

Per-class F1 scores are 0.949721 for Go Full Outdoor, 0.903226 for Shorten & Reduce Intensity, 0.923077 for Move to Filtered Indoor, and 0.666667 for Indoor + Asthma Action Alert. Held-out support is 88, 48, 18, and 6 respectively. The small alert-class support is one reason the calibration and limitations note matters.

Brier score is the mean squared probability error across all four classes on the held-out synthetic cohort. It measures this synthetic task only, not clinical calibration.

## Offline interface and exports

The dashboard includes:

- A decision-first "Right now" card that synthesizes the selected time, scenario, age band, activity, and zone into one glanceable action verb, AQI category, dominant pollutant, 30-minute dose consequence, and plain-language reason.
- Four clickable, keyboard-operable SVG campus zones with live PM2.5, ozone, I/O ratio, and CADR.
- A 24-hour PM2.5 and ozone SVG chart with school-hour shading, default and optimized schedule strips, and an inspectable time slider.
- A dose calculation inspector that shows the complete four-step inhaled-dose math (outdoor concentration, indoor mass balance, minute ventilation, dose) with real plugged-in numbers for the selected time slot.
- A filtration sensitivity explorer SVG bar chart comparing dose saved across all 15 filtration configurations (3 HVAC tiers x 0-4 portable units), with the current selection highlighted.
- Live sliders for outdoor PM2.5, ozone, HVAC tier, cleaner type, portable units, room volume, ACH, recirculation flow, penetration, deposition, age band, and activity.
- A four-step guided tour covering wildfire optimization, Corsi-Rosenthal filtration math, the highway ozone shift, and validation evidence.
- Light and dark themes, responsive layouts, visible focus, text labels in addition to color, and `prefers-reduced-motion: reduce` support.

All exports are local Blob downloads:

- Teacher & Parent Action Card in English or Spanish, with copy and print controls.
- JSON Schedule & Audit Bundle with assumptions, schedules, dose reductions, and validation metrics.
- Hourly CSV Dose Log, plus a detailed 30-minute CSV builder for audits.

## Verification

- `npm test` runs 418 deterministic tests covering AQI boundaries and truncation, ventilation and dose physics, CADR monotonicity, all four schedule presets, ML held-out metrics and baseline advantage, exports, PWA contracts, submission contracts, decision summaries, filtration sensitivity curves, dose calculation inspection, and repeatability.
- `npm run check` checks JavaScript syntax, local named imports, zero dependencies, local-only runtime references, deterministic randomness, relative paths, ASCII punctuation, the zero-byte `.nojekyll`, the MIT license, and the offline manifest and cache.
- `npm run measure` prints the tables above. `npm run measure -- --json` prints the complete measured audit summary.

## Privacy, sources, and limitations

All school campus geometry, diurnal curves, classroom zones, and cohort observations are synthetic. The repository contains no real child names, records, school identifiers, city or state identifiers, or personal campus schedules. No UNICEF, EPA, WHO, school, or health-agency partnership or endorsement is claimed.

Research basis:

- US EPA, 2024 revised PM2.5 AQI breakpoints and the EPA AQI Technical Assistance Document.
- US EPA AQI breakpoints for PM10 and 8-hour ozone.
- WHO Global Air Quality Guidelines 2021, including 24-hour PM2.5 and PM10 guideline values.
- UNICEF clean-air and children's environmental-health problem framing, used as inspiration only.

Limitations:

- The indoor model is single-zone and well-mixed. Real rooms have gradients, opening windows, occupancy effects, and changing weather.
- Ventilation rates and filter efficiencies are explicit educational reference assumptions, not individual medical guidance.
- The classifier is trained and tested on synthetic rule-labeled observations. Its metrics are not clinical validation and should not be presented as real-world accuracy.
- Real deployment requires local school health review, approved action plans, real-world validation, and attention to local emergency guidance.

## AI assistance disclosure

AI coding tools wrote most of the code and tests under solo human direction. No real child data was used.

## License

MIT License. Copyright 2026 draarivpatel-ui. See `LICENSE`.
