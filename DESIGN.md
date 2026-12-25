# BreezeBell Design Record

## Surface mode

Operate. A school health user needs to scan current conditions, change assumptions, compare schedules, and leave with an action card. The interface keeps native controls and a clear working hierarchy ahead of decoration.

## Direction contract

THESIS: Make the clean air mechanism visible beside the decision, refusing a single-AQI dashboard.

OWN-WORLD: Daylight civic-health surfaces with sky and slate neutrals, teal action roles, amber caution roles, crisp local SVG geometry, and compact measurement typography.

STORY: A judge selects a synthetic campus, inspects the live zone and curve, changes filtration or activity, compares dose, and exports a plain-language action.

FIRST VIEWPORT: The BreezeBell title and walkthrough action lead, followed by the offline signal, scenario choices, current AQI badge, and six live indicators. The campus map and dual-curve chart are the next working areas.

FORM: A pinned Operate dashboard from the explicit brief. `seed: none (pinned)`. The brief pins the daylight-first civic-health palette, responsive behavior, dark mode, and reduced-motion support.

FINISH: The build ends with browser inspection, mechanical design findings addressed, token documentation, and the required verification gates.

## Tokens

| Role | Light | Dark |
| --- | --- | --- |
| Page background | #f3f7fa | #101c25 |
| Surface | #ffffff | #172a35 |
| Primary ink | #172b3a | #edf6f7 |
| Secondary ink | #4b6472 | #b5cbd1 |
| Teal action | #147d73 | #5bd0c0 |
| Teal dark text | #0e5d57 | #8ae2d5 |
| Amber caution | #8f5200 | #f2bd63 |
| Border | #d4e2e8 | #34515c |
| Radius | 14px panels, 12px cards, 8px controls | Same |
| Elevation | 0 12px 28px rgba(23, 43, 58, 0.08) | 0 12px 28px rgba(0, 0, 0, 0.24) |

The font stack is the local system UI sans stack. Data and equations use tabular numerals and local monospace only where measurement or code semantics require it. No external font is loaded.

## Composition and interaction

The header provides normal navigation and a theme toggle. Scenario buttons use native button semantics. The campus map uses four keyboard-operable SVG groups with visible text labels. The chart uses local SVG paths and schedule strips. Forms use native ranges and selects. Tables scroll inside their own wrappers on narrow screens.

Motion is limited to short control and zone transitions. `prefers-reduced-motion: reduce` removes smooth scrolling and shortens transitions. Print styles isolate the action card.

## Verification record

Browser previews were inspected at 1280x800 and 390x844. The checks covered console output, document overflow, scenario selection, lab input, chart updates, map selection, theme switching, walkthrough steps, Spanish copy, and Blob downloads. The single design detector pass identified amber contrast and table inset issues. The amber role was darkened to #8f5200, the Good badge to #10746b, and table wrappers received 8px inset padding. Independent contrast calculation measured 5.643:1 for amber on its light caution surface and 5.033:1 for the Good badge on its light background.
