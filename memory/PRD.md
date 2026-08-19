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

## Validation thresholds (CONFIRM WITH USER)
Default "OK" rule = efficiency ≥ 85% AND (failures==0 OR MTTR ≤ 30 min). In `equipment_service.DEFAULT_THRESHOLDS`.

## Backlog / next
- P1: Apply the user's exact "OK" validation rule once provided.
- P2: Auto-populate downtime/failures directly from OCR of the HMI screen.
- P2: Per-shift history / multiple readings per equipment in the Masterfile.
