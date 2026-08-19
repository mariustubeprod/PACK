"""
STEP 2 & 3 — Equipment metrics (timedelta based) + dynamic Masterfile Excel.

This module is fully isolated: it does not touch camera capture, compare_parameters
or any existing OCR logic. It only:
  * converts OCR time strings into timedelta / seconds,
  * computes Total Downtime, Uptime, MTBF, MTTR, Efficiency,
  * flags a record as "OK" when it is inside operational thresholds,
  * builds a structured Excel Masterfile with one 6-column block per equipment.
"""

from datetime import timedelta
from io import BytesIO
import re

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter


# ---------------------------------------------------------------------------
# Operational thresholds used for the "OK" validation flag.
# NOTE: adjust these to your exact rule once confirmed.
# ---------------------------------------------------------------------------
DEFAULT_THRESHOLDS = {
    "min_efficiency": 70.0,      # % — efficiency must be at least this
    "min_mtbf_seconds": 2700,    # 45 min — Mean Time Between Failures at least this
    "max_mttr_seconds": 120,     # 2 min  — Mean Time To Repair at most this
}


# ---------------------------------------------------------------------------
# Time helpers
# ---------------------------------------------------------------------------
def to_seconds(value) -> int:
    """
    Accepts int/float seconds, a timedelta, or an 'HH:MM:SS' / 'HH:MM' string
    (including noisy OCR strings) and returns an int number of seconds.
    """
    if value is None or value == "":
        return 0
    if isinstance(value, timedelta):
        return int(value.total_seconds())
    if isinstance(value, (int, float)):
        return int(value)

    s = str(value).strip()
    if re.fullmatch(r"\d+", s):
        return int(s)

    parts = s.split(":")
    try:
        nums = [int(p) for p in parts]
    except ValueError:
        # Fall back to the strict OCR timestamp parser for noisy input.
        from ocr_service import parse_timestamp
        parsed = parse_timestamp(s)
        return parsed["seconds"] if parsed else 0

    if len(nums) == 3:
        return nums[0] * 3600 + nums[1] * 60 + nums[2]
    if len(nums) == 2:
        return nums[0] * 3600 + nums[1] * 60
    if len(nums) == 1:
        return nums[0]
    return 0


def seconds_to_hhmmss(total_seconds) -> str:
    total = int(round(total_seconds or 0))
    sign = "-" if total < 0 else ""
    total = abs(total)
    h, rem = divmod(total, 3600)
    m, s = divmod(rem, 60)
    return f"{sign}{h:02d}:{m:02d}:{s:02d}"


# ---------------------------------------------------------------------------
# Metrics
# ---------------------------------------------------------------------------
def compute_metrics(uptime, downtime, failures, mtbf=None, mttr=None,
                    efficiency=None, thresholds=None) -> dict:
    """
    Convert uptime/downtime to timedelta and compute the KPIs.
    MTBF, MTTR and Efficiency are used DIRECTLY when read from the HMI; otherwise
    they are derived:
      MTBF = uptime / failures,  MTTR = downtime / failures,
      Efficiency = uptime / (uptime + downtime) * 100.
    "OK" requires: efficiency >= min, MTBF >= min, MTTR <= max.
    """
    thresholds = thresholds or DEFAULT_THRESHOLDS

    uptime_seconds = to_seconds(uptime)
    downtime_seconds = to_seconds(downtime)
    failures = int(failures or 0)
    total_seconds = uptime_seconds + downtime_seconds

    # Prefer values read straight off the screen.
    if mtbf:
        mtbf_seconds = to_seconds(mtbf)
    else:
        mtbf_seconds = (uptime_seconds / failures) if failures > 0 else 0.0
    if mttr:
        mttr_seconds = to_seconds(mttr)
    else:
        mttr_seconds = (downtime_seconds / failures) if failures > 0 else 0.0

    if efficiency is not None and efficiency != "":
        eff = float(efficiency)
    else:
        eff = (uptime_seconds / total_seconds * 100.0) if total_seconds > 0 else 0.0

    status_ok = (
        eff >= thresholds["min_efficiency"]
        and mtbf_seconds >= thresholds["min_mtbf_seconds"]
        and mttr_seconds <= thresholds["max_mttr_seconds"]
    )

    return {
        "failures": failures,
        "uptime_seconds": uptime_seconds,
        "downtime_seconds": downtime_seconds,
        "total_seconds": total_seconds,
        "mtbf_seconds": round(mtbf_seconds, 2),
        "mttr_seconds": round(mttr_seconds, 2),
        "efficiency": round(eff, 2),
        "uptime": seconds_to_hhmmss(uptime_seconds),
        "downtime": seconds_to_hhmmss(downtime_seconds),
        "mtbf": seconds_to_hhmmss(mtbf_seconds),
        "mttr": seconds_to_hhmmss(mttr_seconds),
        "status": "OK" if status_ok else "NOK",
    }


# ---------------------------------------------------------------------------
# Masterfile Excel (dynamic — one 6-column block per equipment)
# ---------------------------------------------------------------------------
_THIN = Side(style="thin", color="B0B0B0")
_BORDER = Border(left=_THIN, right=_THIN, top=_THIN, bottom=_THIN)
_HEADER_FILL = PatternFill("solid", fgColor="1F3B4D")
_SUB_FILL = PatternFill("solid", fgColor="DDE6ED")
_OK_FILL = PatternFill("solid", fgColor="C6EFCE")
_NOK_FILL = PatternFill("solid", fgColor="FFC7CE")
_CENTER = Alignment(horizontal="center", vertical="center", wrap_text=True)
_LEFT = Alignment(horizontal="left", vertical="center", wrap_text=True)


def _set(ws, row, col, value, *, bold=False, fill=None, align=_LEFT, color=None):
    cell = ws.cell(row=row, column=col, value=value)
    cell.border = _BORDER
    cell.alignment = align
    if bold or color or fill:
        cell.font = Font(bold=bold, color=color or "000000")
    if fill:
        cell.fill = fill
    return cell


def build_masterfile(equipments) -> bytes:
    """
    equipments: list of dicts, each:
        {
          "equipment_id": str, "equipment_name": str,
          "metrics": {<compute_metrics output>},
          "consumables": [{"name": "Tools", "value": "..."}, {"name": "Bands", ...}],
        }

    Layout — every equipment owns exactly 6 columns:
        col 1 & 2  -> Technical parameters + calculated metrics (name, value)
        col 3 & 4  -> Consumables (Tools & Bands) (name, value)
        col 5 & 6  -> Status label + "OK"/"NOK" flag
    """
    wb = Workbook()
    ws = wb.active
    ws.title = "Masterfile"
    ws.sheet_view.showGridLines = False

    BLOCK = 6
    for idx, eq in enumerate(equipments):
        c0 = idx * BLOCK + 1  # first column of this equipment's block
        metrics = eq.get("metrics", {}) or {}
        consumables = eq.get("consumables", []) or []
        status = metrics.get("status", "NOK")

        # Row 1 — merged equipment title across the 6 columns.
        ws.merge_cells(start_row=1, start_column=c0, end_row=1, end_column=c0 + BLOCK - 1)
        _set(ws, 1, c0, eq.get("equipment_name") or eq.get("equipment_id") or f"Equipment {idx+1}",
             bold=True, fill=_HEADER_FILL, align=_CENTER, color="FFFFFF")

        # Row 2 — sub headers for the three pairs of columns.
        _set(ws, 2, c0 + 0, "Parametru / Metric", bold=True, fill=_SUB_FILL, align=_CENTER)
        _set(ws, 2, c0 + 1, "Valoare", bold=True, fill=_SUB_FILL, align=_CENTER)
        _set(ws, 2, c0 + 2, "Consumabil", bold=True, fill=_SUB_FILL, align=_CENTER)
        _set(ws, 2, c0 + 3, "Cant.", bold=True, fill=_SUB_FILL, align=_CENTER)
        _set(ws, 2, c0 + 4, "Status", bold=True, fill=_SUB_FILL, align=_CENTER)
        _set(ws, 2, c0 + 5, "OK?", bold=True, fill=_SUB_FILL, align=_CENTER)

        # Left pair (cols 1 & 2): metrics/parameters.
        metric_rows = [
            ("Uptime", metrics.get("uptime", "00:00:00")),
            ("Total Downtime", metrics.get("downtime", "00:00:00")),
            ("Failures", metrics.get("failures", 0)),
            ("MTBF", metrics.get("mtbf", "00:00:00")),
            ("MTTR", metrics.get("mttr", "00:00:00")),
            ("Efficiency", f"{metrics.get('efficiency', 0)} %"),
        ]
        # Right pair (cols 3 & 4): consumables (Tools & Bands, dynamic).
        cons_rows = [(c.get("name", ""), c.get("value", "")) for c in consumables]

        n = max(len(metric_rows), len(cons_rows))
        for i in range(n):
            r = 3 + i
            if i < len(metric_rows):
                _set(ws, r, c0 + 0, metric_rows[i][0])
                _set(ws, r, c0 + 1, metric_rows[i][1], align=_CENTER)
            else:
                _set(ws, r, c0 + 0, "")
                _set(ws, r, c0 + 1, "")
            if i < len(cons_rows):
                _set(ws, r, c0 + 2, cons_rows[i][0])
                _set(ws, r, c0 + 3, cons_rows[i][1], align=_CENTER)
            else:
                _set(ws, r, c0 + 2, "")
                _set(ws, r, c0 + 3, "")

            # Status pair (cols 5 & 6): auto "OK" text for validated rows.
            _set(ws, r, c0 + 4, "Status", align=_CENTER)
            _set(ws, r, c0 + 5, status, bold=True, align=_CENTER,
                 fill=_OK_FILL if status == "OK" else _NOK_FILL)

        # Column widths for this block.
        widths = [20, 14, 16, 10, 10, 8]
        for j, w in enumerate(widths):
            ws.column_dimensions[get_column_letter(c0 + j)].width = w

    if not equipments:
        _set(ws, 1, 1, "No equipment readings available", bold=True)

    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()
