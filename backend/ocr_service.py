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
    "uptime":   ["uptime", "runtime", "running", "workingtime",
                 "timpfunctionare", "timpfunc", "functionare",
                 "timpdelucru", "timpproductie", "productie"],
    "downtime": ["downtime", "stoptime", "timpoprire", "timpopriri", "timpstop",
                 "timpstationare", "stationare", "timpnefunctionare", "nefunctionare"],
    "failures": ["failures", "faults", "defecte", "avarii", "erori", "stops",
                 "opriri", "oprire", "nropriri", "numaropriri", "nrdefecte",
                 "nrstop", "nrerori", "numaropr"],
    "tools":    ["tools", "scule", "unelte", "cutit", "cutite", "cutter"],
    "bands":    ["bands", "band", "benzi", "banda", "curea", "curele", "belt", "belts"],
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


def _value_for_field(field, label_det, dets):
    """Get the value for a matched label: from the same OCR box, else the box to the right."""
    is_time = field in ("uptime", "downtime")
    txt = label_det["text"]

    if is_time:
        ts = parse_timestamp(txt)
        if ts:
            return ts["time"]
    else:
        ints = re.findall(r"-?\d+", txt.replace(" ", ""))
        if ints:
            return int(ints[-1])  # value usually trails the label

    # Value lives in a separate box on the same row, to the right of the label.
    row_tol = max(label_det.get("h", 12), 12) * 1.3
    neigh = [d for d in dets if d is not label_det
             and abs(d["cy"] - label_det["cy"]) <= row_tol
             and d["cx"] >= label_det["cx"]]
    neigh.sort(key=lambda d: d["cx"])
    for d in neigh:
        if is_time:
            ts = parse_timestamp(d["text"])
            if ts:
                return ts["time"]
        else:
            n = _extract_int(d["text"])
            if n is not None:
                return n
    return None


def extract_hmi_report(image_bytes: bytes) -> dict:
    """
    Read every needed field from one HMI photo in a single OCR pass, so the
    operator only types the equipment name. Returns:
        {
          "uptime": "HH:MM:SS" | "",
          "downtime": "HH:MM:SS" | "",
          "failures": int,
          "consumables": [{"name":"Tools","value":".."},{"name":"Bands","value":".."}],
          "timestamps": [{raw,time,seconds,cx,cy}...],
          "fields": [{field,label,value}...]   # what was matched, for review
        }
    """
    dets = _raw_detections(image_bytes)

    report = {
        "uptime": "",
        "downtime": "",
        "failures": 0,
        "consumables": [],
        "timestamps": [],
        "fields": [],
    }

    matched = {}
    for d in dets:
        field = _match_hmi_field(d["text"])
        if not field or field in matched:
            continue
        val = _value_for_field(field, d, dets)
        if val is None:
            continue
        matched[field] = val
        report["fields"].append({"field": field, "label": d["text"], "value": val})

    if "uptime" in matched:
        report["uptime"] = matched["uptime"]
    if "downtime" in matched:
        report["downtime"] = matched["downtime"]
    if "failures" in matched:
        try:
            report["failures"] = int(matched["failures"])
        except (TypeError, ValueError):
            report["failures"] = 0
    if "tools" in matched:
        report["consumables"].append({"name": "Tools", "value": str(matched["tools"])})
    if "bands" in matched:
        report["consumables"].append({"name": "Bands", "value": str(matched["bands"])})

    # Every timestamp on the screen (from the SAME detections — no second OCR pass).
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

    # Positional fallback if the time labels were not matched.
    if not report["uptime"] and report["timestamps"]:
        report["uptime"] = report["timestamps"][0]["time"]
    if not report["downtime"] and len(report["timestamps"]) > 1:
        report["downtime"] = report["timestamps"][1]["time"]

    return report
