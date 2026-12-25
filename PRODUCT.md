# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Plain static HTML, CSS, and JavaScript modules. The explicit brief pins zero npm dependencies, zero build step, and zero backend.

## Users

School nurses, PE teachers, coaches, and families evaluating synthetic school-hour air quality scenarios. Judges inspect the calculations, validation evidence, and exports during a short offline demonstration.

## Product Purpose

BreezeBell turns pollutant concentrations, child-specific ventilation, indoor mass balance, and a bell schedule into an inspectable activity recommendation. Success means a user can explain why a schedule or filtration change lowers estimated inhaled dose.

## Positioning

The studio shows the physical calculation and the held-out model evidence beside the recommendation. It does not reduce the decision to a single AQI number.

## Operating Context

The app runs as a local static PWA after the first same-origin load. All campus profiles and classroom cohorts are synthetic. Exports are generated locally as text, JSON, and CSV files.

## Capabilities and Constraints

- EPA AQI piecewise-linear calculations for PM2.5, PM10, and 8-hour ozone.
- Pediatric ventilation and single-zone indoor filtration physics.
- Four deterministic school-day scenarios and schedule comparison.
- On-device softmax logistic regression with held-out metrics.
- English and Spanish action cards, JSON audit bundle, and CSV dose log.
- Educational decision support only, not medical advice.
- No real child records, no personal campus identifiers, and no runtime network dependency.

## Brand Commitments

The name is BreezeBell. The brief pins a daylight-first civic-health interface with sky, slate, teal, and amber roles, a dark mode, responsive layouts, and reduced-motion support.

## Evidence on Hand

Engine outputs are measured by the local test and measurement scripts. Research references are the EPA 2024 PM2.5 AQI revision, the EPA AQI Technical Assistance Document, and the WHO 2021 air quality guidelines. No clinical validation or real school measurements are claimed.

## Product Principles

- Show the mechanism beside the answer.
- Use synthetic data and label it clearly.
- Prefer actionable schedule and filtration changes.
- Keep the app inspectable without a network.

## Accessibility & Inclusion

Use semantic controls, keyboard-operable SVG zones, visible focus, high contrast, responsive layout, text labels in addition to color, and reduced-motion support.
