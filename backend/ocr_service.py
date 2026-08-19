import os
import re
import cv2
import numpy as np
import threading

_ocr_instance = None
_lock = threading.Lock()

_IGNORED_WORDS = {"dcp+e1", "73u0", "bpa", "allen-bradley", "panelview", "rețetă", "blanc", "cutie", "1.1", "ab"}

def _build_ocr():
    from rapidocr_onnxruntime import RapidOCR
    # Folosim setările default, sunt cele mai bune și nu distorsionează textul
    return RapidOCR()

def _get_ocr():
    global _ocr_instance
    if _ocr_instance is None:
        with _lock:
            if _ocr_instance is None:
                _ocr_instance = _build_ocr()
    return _ocr_instance

def _normalize_name(s: str) -> str:
    """Pentru denumiri: Elimină complet spațiile, cratimele și underscore-urile pentru potrivire sigură."""
    if not s:
        return ""
    return re.sub(r'[\s\-_]', '', str(s)).lower()

def _raw_detections(image_bytes: bytes):
    ocr = _get_ocr()
    
    # Citim imaginea rapid din memorie, fără s-o procesăm extrem, pentru a nu strica claritatea
    nparr = np.frombuffer(image_bytes, np.uint8)
    img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)

    result, _elapse = ocr(img)

    dets = []
    for item in (result or []):
        try:
            box, text = item[0], item[1]
        except (IndexError, TypeError):
            continue
        text_str = str(text).strip()
        if not text_str:
            continue
        
        if text_str.lower() in _IGNORED_WORDS or re.match(r"^[↑↓→←]+$", text_str):
            continue
            
        try:
            xs = [float(p[0]) for p in box]
            ys = [float(p[1]) for p in box]
        except (TypeError, ValueError, IndexError):
            continue
            
        dets.append({
            "text": text_str,
            "cx": sum(xs) / len(xs),
            "cy": sum(ys) / len(ys),
            "left": min(xs),
            "h": max(ys) - min(ys),
        })
    return dets

def _parse_structured_parameters(dets):
    if not dets:
        return []

    ys_all = [d["cy"] for d in dets]
    if ys_all:
        min_y, max_y = min(ys_all), max(ys_all)
        height_span = max_y - min_y
        table_dets = [d for d in dets if (min_y + height_span * 0.15) <= d["cy"] <= (min_y + height_span * 0.85)]
    else:
        table_dets = dets

    dets_sorted = sorted(table_dets, key=lambda d: d["cy"])
    
    rows = []
    if not dets_sorted:
        return []
        
    current_row = [dets_sorted[0]]
    for d in dets_sorted[1:]:
        if abs(d["cy"] - current_row[0]["cy"]) < max(d["h"], current_row[0]["h"]) * 0.8:
            current_row.append(d)
        else:
            rows.append(current_row)
            current_row = [d]
    if current_row:
        rows.append(current_row)

    structured = []
    for row in rows:
        row_sorted = sorted(row, key=lambda d: d["left"])
        row_clean = [d for d in row_sorted if not re.match(r"^[↑↓→←]+$", d["text"])]
        
        if len(row_clean) >= 2:
            # AICI ERA BUBA! Am scos cratima din .strip() ca să nu ne mai șteargă numerele negative!
            name = row_clean[0]["text"].strip(" :")
            val_parts = [d["text"] for d in row_clean[1:]]
            val_full = " ".join(val_parts).strip(" :")
            
            unit = ""
            value = val_full
            
            match_num = re.search(r'(-?\d[\d.,]*)', val_full)
            if match_num:
                value = match_num.group(1)
                unit = val_full[match_num.end():].strip()

            if name and value and len(name) < 35 and not re.match(r"^[=+\d]+$", name):
                structured.append({
                    "name": name,
                    "value": value,
                    "unit": unit
                })

    return structured

def run_ocr_structured(image_bytes: bytes):
    dets = _raw_detections(image_bytes)
    parsed = _parse_structured_parameters(dets)
    
    lines = []
    seen = set()
    for p in parsed:
        line_str = f"{p['name']} : {p['value']} {p['unit']}".strip()
        key = _normalize_name(line_str)
        if key and key not in seen:
            seen.add(key)
            lines.append(line_str)
            
    return lines, parsed

def run_ocr_on_bytes(image_bytes: bytes):
    lines, _rows = run_ocr_structured(image_bytes)
    return lines

def compare_parameters(ocr_lines, parameters):
    results = []
    passed = 0
    
    for p in parameters:
        name = p.get("name", "")
        value = str(p.get("value", "")).strip()
        unit = p.get("unit", "") or ""

        norm_name = _normalize_name(name)
        norm_val = str(value).strip().lower().replace("o", "0")
        norm_unit = str(unit).strip().lower().replace("o", "0")

        value_found = False
        unit_found = True
        matched_line = None

        for orig_line in ocr_lines:
            parts = orig_line.split(":", 1)
            raw_ocr_name = parts[0] if len(parts) > 1 else orig_line
            raw_ocr_val = parts[1] if len(parts) > 1 else ""

            norm_ocr_name = _normalize_name(raw_ocr_name)
            norm_ocr_val = str(raw_ocr_val).strip().lower().replace("o", "0")

            if norm_name in norm_ocr_name or norm_ocr_name in norm_name:
                ocr_tokens = re.findall(r'-?\d+[\d.,]*|[a-zA-Z]+', norm_ocr_val)
                
                if norm_val in ocr_tokens or norm_val == norm_ocr_val:
                    value_found = True
                    matched_line = orig_line
                    
                    if norm_unit:
                        if norm_unit not in norm_ocr_val:
                            unit_found = False
                    break

        status = "pass" if (value_found and unit_found) else "fail"
        if status == "pass":
            passed += 1
            
        results.append({
            "parameter_id": p.get("id"),
            "name": name,
            "expected": f"{value} {unit}".strip(),
            "value_found": value_found,
            "unit_found": unit_found,
            "matched_text": matched_line,
            "status": status,
        })
        
    return {
        "results": results,
        "passed": passed,
        "total": len(parameters),
        "all_pass": passed == len(parameters) and len(parameters) > 0,
        "ocr_lines": ocr_lines,
    }



# ============================================================================
# STEP 1 — STRICT TIMESTAMP OCR (added module, does NOT touch compare_parameters)
# ----------------------------------------------------------------------------
# RapidOCR (ONNX) has no engine-level character whitelist like Tesseract, so we
# enforce a strict "numbers + colons only" whitelist in post-processing:
#   1. map the OCR characters most commonly confused with digits back to digits
#   2. drop every character that is not a digit or a colon
#   3. isolate the running time with a strict HH:MM:SS regex (ignoring noise)
# ============================================================================

# Common OCR misreads -> digit / colon (HMI screens use a 7-seg-like font).
_TIME_CONFUSION = str.maketrans({
    "O": "0", "o": "0", "D": "0", "Q": "0",
    "l": "1", "I": "1", "i": "1", "|": "1", "!": "1",
    "Z": "2", "z": "2",
    "E": "3",
    "A": "4",
    "S": "5", "s": "5",
    "G": "6", "b": "6",
    "T": "7",
    "B": "8",
    "g": "9", "q": "9",
    ";": ":", ".": ":", ",": ":", "-": ":", " ": "",
})

# Strict regexes: full HH:MM:SS first, then a HH:MM fallback.
_TIME_HMS_RE = re.compile(r"(\d{1,3}):([0-5]?\d):([0-5]?\d)")
_TIME_HM_RE = re.compile(r"(\d{1,3}):([0-5]?\d)")


def _time_to_seconds(h, m, s=0) -> int:
    return int(h) * 3600 + int(m) * 60 + int(s)


def _whitelist_time_text(text: str) -> str:
    """Keep ONLY numbers and colons (strict whitelist) after fixing confusions."""
    if not text:
        return ""
    t = str(text).translate(_TIME_CONFUSION)
    t = re.sub(r"[^0-9:]", "", t)        # strict whitelist: digits + colon only
    t = re.sub(r":{2,}", ":", t).strip(":")
    return t


# Loose time-like candidate: digits + digit-confusable letters, colon-confusable seps.
_TIME_CANDIDATE_RE = re.compile(
    r"[0-9OoDQIlZzSsGbBTgq|!]{1,3}[:;.,][0-9OoDQIlZzSsGbBTgq|!]{2}"
    r"(?:[:;.,][0-9OoDQIlZzSsGbBTgq|!]{2})?"
)


def _match_clean_time(cleaned):
    m = _TIME_HMS_RE.search(cleaned)
    if m:
        h, mm, ss = int(m.group(1)), int(m.group(2)), int(m.group(3))
        return {"time": f"{h:02d}:{mm:02d}:{ss:02d}", "seconds": _time_to_seconds(h, mm, ss)}
    m = _TIME_HM_RE.search(cleaned)
    if m:
        h, mm = int(m.group(1)), int(m.group(2))
        return {"time": f"{h:02d}:{mm:02d}:00", "seconds": _time_to_seconds(h, mm, 0)}
    return None


def parse_timestamp(text: str):
    """
    Parse a running time out of a possibly noisy OCR string.
    Strategy (so label words never corrupt the number):
      1. strict regex on the RAW text (HMI digits are usually already clean),
      2. else isolate time-like candidates and whitelist-clean ONLY those,
      3. else whitelist-clean the whole string as a last resort.
    Returns {"time": "HH:MM:SS", "seconds": int} or None.
    """
    if not text:
        return None
    raw = str(text)

    hit = _match_clean_time(raw)
    if hit:
        return hit

    for cand in _TIME_CANDIDATE_RE.findall(raw):
        hit = _match_clean_time(_whitelist_time_text(cand))
        if hit:
            return hit

    return _match_clean_time(_whitelist_time_text(raw))


def extract_timestamps(image_bytes: bytes):
    """
    Strict timestamp extraction from an HMI screen photo.
    Reuses the shared RapidOCR instance and _raw_detections, then keeps only
    detections that resolve to a valid HH:MM:SS / HH:MM time. Every surrounding
    text (labels, units, arrows, noise) is ignored by the whitelist + regex.

    Returns a list (sorted top->bottom, left->right) of:
        {"raw": <original text>, "time": "HH:MM:SS", "seconds": int, "cx", "cy"}
    """
    dets = _raw_detections(image_bytes)
    results = []
    seen = set()
    for d in dets:
        parsed = parse_timestamp(d["text"])
        if not parsed:
            continue
        key = (parsed["time"], round(d["cx"]), round(d["cy"]))
        if key in seen:
            continue
        seen.add(key)
        results.append({
            "raw": d["text"],
            "time": parsed["time"],
            "seconds": parsed["seconds"],
            "cx": d["cx"],
            "cy": d["cy"],
        })
    results.sort(key=lambda r: (r["cy"], r["cx"]))
    return results


# ============================================================================
# HMI ONE-SHOT READER — read ALL fields from a single HMI photo.
# The operator only types the equipment name; uptime, downtime, failures and
# consumables (Tools/Bands) are read straight off the screen. Runs a SINGLE OCR
# pass (Pi-friendly) and reuses the existing structured parser.
# ============================================================================

# Keyword synonyms (RO + EN), matched against the normalized label text.
# NOTE: downtime keys are time-qualified ("timp...") so "Nr Opriri" (a stop COUNT)
# is classified as a failure, while "Timp Oprire" (stop TIME) is downtime.
_HMI_FIELD_KEYWORDS = {
    "mtbf":       ["mtbf"],
    "mttr":       ["mttr"],
    "production": ["durationproduction", "production", "productie"],
    "starving":   ["starving", "durationnoproducts", "noproducts", "noproduct", "lipsaprodus"],
    "uptime":     ["durationrunning", "running", "uptime", "runtime", "workingtime",
                   "timpfunctionare", "timpfunc", "functionare", "timpdelucru"],
    "total":      ["lastreset", "durationlastreset", "sincereset", "timptotal"],
    "downtime":   ["downtime", "stoptime", "timpoprire", "timpopriri", "timpstop",
                   "timpstationare", "timpnefunctionare", "nefunctionare"],
    "failures":   ["failures", "faults", "stops", "defecte", "avarii", "erori",
                   "nropriri", "numaropriri", "nrdefecte", "nrstop", "nrerori"],
}

# Digit -> most likely letter, used only for fuzzy LABEL keyword matching.
_LABEL_DIGIT_TO_ALPHA = str.maketrans({
    "0": "o", "1": "i", "2": "z", "3": "e", "4": "a",
    "5": "s", "6": "g", "7": "t", "8": "b", "9": "g",
})


def _match_hmi_field(text: str):
    # OCR often reads letters as digits on 7-seg-like HMI fonts (O->0, I->1, S->5...).
    # Match keywords against BOTH the normalized label and a digit->letter variant.
    base = _normalize_name(text)
    alpha = base.translate(_LABEL_DIGIT_TO_ALPHA)
    for field, keys in _HMI_FIELD_KEYWORDS.items():
        for k in keys:
            if k in base or k in alpha:
                return field
    return None


def _extract_int(text):
    m = re.search(r"-?\d+", str(text).replace(" ", ""))
    return int(m.group()) if m else None


def _row_value_tokens(label_det, dets, max_gap=520, tol=16):
    """OCR boxes on the same row as a label, to its right, within a cx window.
    The cx window prevents grabbing values from the other half of a dense screen."""
    lx, ly = label_det["cx"], label_det["cy"]
    toks = [d for d in dets if d is not label_det
            and lx < d["cx"] <= lx + max_gap
            and abs(d["cy"] - ly) <= tol]
    toks.sort(key=lambda d: d["cx"])
    return toks


_PCT_RE = re.compile(r"^\d{1,3}([.,]\d+)?$")


def _has_colon(txt):
    return (":" in txt) or ("：" in txt)


def _split_pct(tokens):
    """Separate a trailing percentage/number column from the time tokens."""
    if len(tokens) >= 2:
        last = tokens[-1]["text"].strip()
        if not _has_colon(last) and _PCT_RE.match(last) \
                and any(_has_colon(t["text"]) for t in tokens[:-1]):
            return tokens[:-1], float(last.replace(",", "."))
    return tokens, None


def _reconstruct_time(tokens):
    """Rebuild HH:MM:SS from possibly-split OCR boxes (e.g. '12:47' + '：52')."""
    for t in tokens:
        if t["text"].count(":") + t["text"].count("：") >= 2:
            ts = parse_timestamp(t["text"])
            if ts:
                return ts
    h = m = s = None
    for t in tokens:
        ints = re.findall(r"\d+", t["text"])
        if not ints:
            continue
        if _has_colon(t["text"]) and len(ints) >= 2 and h is None:
            h, m = int(ints[0]), int(ints[1])
        elif h is not None and s is None:
            s = int(ints[-1])
    if h is not None:
        s = (s or 0) % 100
        return {"time": f"{h:02d}:{m:02d}:{s:02d}", "seconds": h * 3600 + m * 60 + s}
    return parse_timestamp("".join(t["text"] for t in tokens))


def _fmt_hhmmss(total):
    total = int(max(total, 0))
    h, rem = divmod(total, 3600)
    m, s = divmod(rem, 60)
    return f"{h:02d}:{m:02d}:{s:02d}"


def extract_hmi_report(image_bytes: bytes) -> dict:
    """
    Read every needed field from one HMI photo in a single OCR pass, so the
    operator only types the equipment name. Reads MTBF / MTTR / Running(uptime)+%
    directly off the screen when present (e.g. BPA PanelView 'Statistics' page)
    and falls back to deriving them otherwise.

    Returns:
        {
          "uptime","downtime","mtbf","mttr": "HH:MM:SS" | "",
          "efficiency": float | None,
          "failures": int,                 # number of events, when shown
          "consumables": [...],
          "timestamps": [...],             # every time on the screen
          "fields": [{field,label,value}]  # what was matched, for review
        }
    """
    dets = _raw_detections(image_bytes)

    report = {
        "uptime": "", "downtime": "", "mtbf": "", "mttr": "",
        "efficiency": None, "failures": 0,
        "bags": None, "cases": None, "timestamps": [], "fields": [],
    }

    matched = set()
    uptime_seconds = total_seconds = None
    production_seconds = starving_seconds = None
    events_number = None

    for d in dets:
        field = _match_hmi_field(d["text"])
        if not field or field in matched:
            continue
        toks = _row_value_tokens(d, dets)
        if not toks:
            continue
        time_toks, pct = _split_pct(toks)

        if field in ("mtbf", "mttr"):
            ts = _reconstruct_time(time_toks)
            if not ts:
                continue
            matched.add(field)
            report[field] = ts["time"]
            report["fields"].append({"field": field, "label": d["text"], "value": ts["time"]})
            # number of events (≈ failures) trails the time in the same box: "0:18:43049"
            for t in time_toks:
                mm = re.search(r"\d{1,3}:\d{2}:\d{2}(\d{1,4})", t["text"])
                if mm and events_number is None:
                    events_number = int(mm.group(1))

        elif field == "uptime":
            ts = _reconstruct_time(time_toks)
            if not ts:
                continue
            matched.add(field)
            report["uptime"] = ts["time"]
            uptime_seconds = ts["seconds"]
            report["fields"].append({"field": "uptime", "label": d["text"], "value": ts["time"]})

        elif field == "production":
            ts = _reconstruct_time(time_toks)
            if not ts:
                continue
            matched.add(field)
            production_seconds = ts["seconds"]
            report["fields"].append({"field": "production", "label": d["text"], "value": ts["time"]})

        elif field == "starving":
            ts = _reconstruct_time(time_toks)
            if not ts:
                continue
            matched.add(field)
            starving_seconds = ts["seconds"]
            report["fields"].append({"field": "starving", "label": d["text"], "value": ts["time"]})

        elif field == "total":
            ts = _reconstruct_time(time_toks)
            if not ts:
                continue
            matched.add(field)
            total_seconds = ts["seconds"]
            report["fields"].append({"field": "total", "label": d["text"], "value": ts["time"]})

        elif field == "downtime":
            ts = _reconstruct_time(time_toks)
            if not ts:
                continue
            matched.add(field)
            report["downtime"] = ts["time"]
            report["fields"].append({"field": "downtime", "label": d["text"], "value": ts["time"]})

        elif field == "failures":
            val = next((_extract_int(t["text"]) for t in toks
                        if _extract_int(t["text"]) is not None), None)
            if val is not None:
                matched.add(field)
                report["failures"] = val
                report["fields"].append({"field": "failures", "label": d["text"], "value": val})

    # Efficiency = (Duration Production + Duration Starving) / Duration Last reset.
    # We compute it from durations and deliberately do NOT read the on-screen % values.
    if total_seconds and (production_seconds is not None or starving_seconds is not None):
        good = (production_seconds or 0) + (starving_seconds or 0)
        report["efficiency"] = round(good / total_seconds * 100.0, 2)

    # Bags & Cases from the "Shift" counters block.
    bags, cases = _read_shift_counts(dets)
    report["bags"] = bags
    report["cases"] = cases

    # Downtime fallback = total (since reset) - running uptime.
    if not report["downtime"] and total_seconds is not None and uptime_seconds is not None:
        report["downtime"] = _fmt_hhmmss(total_seconds - uptime_seconds)

    # Failures fallback = number of events shown next to MTBF/MTTR.
    if report["failures"] == 0 and events_number is not None:
        report["failures"] = events_number

    # All timestamps on the screen (from the SAME detections — no 2nd OCR pass).
    seen = set()
    for d in dets:
        ts = parse_timestamp(d["text"])
        if not ts:
            continue
        key = (ts["time"], round(d["cx"]), round(d["cy"]))
        if key in seen:
            continue
        seen.add(key)
        report["timestamps"].append({
            "raw": d["text"], "time": ts["time"], "seconds": ts["seconds"],
            "cx": d["cx"], "cy": d["cy"],
        })
    report["timestamps"].sort(key=lambda r: (r["cy"], r["cx"]))

    # Positional fallback ONLY if no structured time was matched at all.
    if not (report["uptime"] or report["mtbf"] or report["mttr"]) and report["timestamps"]:
        report["uptime"] = report["timestamps"][0]["time"]
        if len(report["timestamps"]) > 1:
            report["downtime"] = report["timestamps"][1]["time"]

    return report



# ============================================================================
# Shift counters (Bags & Cases) and breadcrumb page-name reader
# ============================================================================
def _read_shift_counts(dets):
    """Read Bags (Products) and Cases from the 'Shift' block on the left."""
    shift = next((d for d in dets if _normalize_name(d["text"]) == "shift"), None)
    if not shift:
        return None, None

    def count_for(word):
        cands = [d for d in dets
                 if _normalize_name(d["text"]) == word
                 and d["cx"] < 550 and d["cy"] > shift["cy"]]
        if not cands:
            return None
        label = min(cands, key=lambda d: d["cy"])  # first matching row below "Shift"
        for t in _row_value_tokens(label, dets):
            n = _extract_int(t["text"])
            if n is not None:
                return n
        return None

    return count_for("products"), count_for("cases")


def _extract_recipe(dets):
    for d in dets:
        txt = str(d["text"])
        low = txt.lower().replace(" ", "")
        if low.startswith("recipe:"):
            return txt.split(":", 1)[1].strip()
    return ""


def extract_page_name(image_bytes: bytes) -> dict:
    """
    Read the HMI breadcrumb (menu path) to know which page the photo shows.
    Returns {"page_name": <last segment>, "path": [segments...], "recipe": <str>}.
    """
    dets = _raw_detections(image_bytes)

    anchor = next((d for d in dets if _normalize_name(d["text"]) == "process"), None)
    if anchor is None:
        tabs = [d for d in dets if _normalize_name(d["text"]) in ("parameters", "information", "manual")]
        if tabs:
            tab_cy = min(t["cy"] for t in tabs)
            above = [d for d in dets if d["cy"] < tab_cy - 5 and d["cy"] > 90]
            if above:
                top = max(d["cy"] for d in above)
                anchor = next((d for d in above if abs(d["cy"] - top) <= 20), None)

    if anchor is None:
        return {"page_name": "", "path": [], "recipe": _extract_recipe(dets)}

    row = [d for d in dets if abs(d["cy"] - anchor["cy"]) <= 20]
    row.sort(key=lambda d: d["cx"])
    segs = [re.sub(r"^[>\s]+", "", d["text"]).strip() for d in row]
    segs = [s for s in segs if s]
    return {
        "page_name": segs[-1] if segs else "",
        "path": segs,
        "recipe": _extract_recipe(dets),
    }
