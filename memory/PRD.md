# PRD — PACK OCR Timestamp + Masterfile Feature

## Original problem statement
Add OCR timestamp reading, backend data processing (MTBF/MTTR/Uptime/Downtime/Efficiency),
and a structured Excel Masterfile export to an existing FastAPI + React + MongoDB app
(Raspberry Pi 5, Arducam via rpicam-still, RapidOCR). Do not modify camera capture logic
or the existing `compare_parameters`. Keep OCR lightweight.

## Architecture
- Backend: FastAPI (`/app/backend/server.py`), MongoDB via `MONGO_URL`/`DB_NAME`.
- OCR: RapidOCR (ONNX) — shared instance in `ocr_service.py`.
- New isolated module `equipment_service.py` for metrics + Excel (openpyxl).
- Frontend: React (CRA + craco), new page `pages/Masterfile.js`, nav link in `Layout.js`.

## Implemented (2026-08-19)
- **Step 1 — Strict timestamp OCR** (`ocr_service.py`, appended, existing funcs untouched):
  `parse_timestamp`, `extract_timestamps` — confusion-map + strict digits/colon whitelist + `\d{1,2}:\d{2}:\d{2}` regex.
- **Step 2 — Metrics** (`equipment_service.py`): timedelta conversion, Uptime, Total Downtime,
  MTBF (uptime/failures), MTTR (downtime/failures), Efficiency, and "OK"/"NOK" validation flag.
  Endpoints: `POST /api/ocr/timestamps`, `POST /api/equipment/readings`, `GET /api/equipment/readings`, `DELETE /api/equipment/readings/{id}`.
- **Step 3 — Masterfile Excel** (`GET /api/equipment/masterfile`): dynamic, one 6-column block per
  equipment (cols 1&2 metrics, cols 3&4 consumables Tools/Bands, cols 5&6 auto "OK"/"NOK" status).
- Frontend Masterfile page: HMI photo upload → timestamps, reading form, KPI list, Excel export.

## Validation thresholds (CONFIRMED by user)
"OK" requires ALL: MTTR ≤ 2 min, MTBF ≥ 45 min, Efficiency ≥ 70%.
Set in `equipment_service.DEFAULT_THRESHOLDS` (max_mttr_seconds=120, min_mtbf_seconds=2700, min_efficiency=70).

## HMI one-shot reader (real BPA / PanelView 'Statistics' screen)
`ocr_service.extract_hmi_report` reads MTBF, MTTR, Running(uptime), Production, Starving(No products),
Last reset and the Shift counters (Bags=Products, Cases) directly off the screen (single OCR pass,
cx-windowed row parsing, reconstructs split times like `12:47`+`：52`, digit→letter fuzzy label match).
Downtime = Last reset − Running.
Efficiency = (Duration Production + Duration Starving) / Duration Last reset  — computed from durations,
NOT read from the on-screen % values.
`POST /api/equipment/analyze` returns the auto-filled reading (uptime, downtime, mtbf, mttr, efficiency,
failures, bags, cases) + computed status. Tools/Bands consumables removed.

## Recipe verification by photo (page-name check) — Part B
`ocr_service.extract_page_name` reads the HMI breadcrumb (anchored on 'Process'); the rightmost segment
is the page (e.g. 'Indexingbelt', 'Tool'), plus the recipe from the top bar.
`POST /api/pages/{page_id}/verify-photo`: if the photo's page name != the app page name -> returns
{match:false, message:"switch the equipment to '<expected>' page ..."}. If it matches -> runs the
existing `compare_parameters` (unchanged) and returns pass/fail per parameter.
Frontend VerifyPage upload button now uses this endpoint and shows a wrong-page warning banner.

## Backlog / next
- P1: Apply the user's exact "OK" validation rule once provided.
- P2: Auto-populate downtime/failures directly from OCR of the HMI screen.
- P2: Per-shift history / multiple readings per equipment in the Masterfile.
