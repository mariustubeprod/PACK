"""Tests for OCR row pairing bug fix + token-accurate verify."""
import os
import uuid
import pytest
import requests

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
API = f"{BASE_URL}/api"
ADMIN_EMAIL = "admin@machinedb.io"
ADMIN_PASSWORD = "admin123"
BPA_IMAGE = "/tmp/bpa.png"


@pytest.fixture(scope="module")
def admin_headers():
    r = requests.post(f"{API}/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD}, timeout=30)
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


@pytest.fixture(scope="module")
def scaffold(admin_headers):
    """Create machine/recipe/page and clean up after tests."""
    m = requests.post(f"{API}/machines", json={"name": f"TEST_BPA_{uuid.uuid4().hex[:6]}"}, headers=admin_headers).json()
    r = requests.post(f"{API}/machines/{m['id']}/recipes", json={"name": "TEST_Recipe"}, headers=admin_headers).json()
    p = requests.post(f"{API}/recipes/{r['id']}/pages", json={"name": "TEST_Page"}, headers=admin_headers).json()
    yield {"machine_id": m["id"], "recipe_id": r["id"], "page_id": p["id"]}
    # cleanup
    requests.delete(f"{API}/machines/{m['id']}", headers=admin_headers)


class TestOcrExtractRows:
    def test_bpa_image_exists(self):
        assert os.path.exists(BPA_IMAGE), "Missing /tmp/bpa.png"

    def test_extract_returns_lines_and_rows(self, admin_headers):
        with open(BPA_IMAGE, "rb") as f:
            r = requests.post(f"{API}/ocr/extract",
                              files={"file": ("bpa.png", f, "image/png")},
                              headers=admin_headers, timeout=180)
        assert r.status_code == 200, r.text
        data = r.json()
        assert "lines" in data and isinstance(data["lines"], list)
        assert "rows" in data and isinstance(data["rows"], list)
        # rows must be paired name+value+unit dicts (not two separate entries)
        assert len(data["rows"]) >= 1, f"No rows parsed. lines={data['lines']}"
        for row in data["rows"]:
            assert set(["name", "value", "unit"]).issubset(row.keys())
            assert row["name"], f"row missing name: {row}"
            assert row["value"], f"row missing value: {row}"
        # Names must not be pure digits (that would indicate value in name column)
        for row in data["rows"]:
            assert not row["name"].strip().lstrip("-").replace(".", "").isdigit(), \
                f"Row name looks like a value (bug): {row}"

    def test_lines_are_deduplicated(self, admin_headers):
        with open(BPA_IMAGE, "rb") as f:
            r = requests.post(f"{API}/ocr/extract",
                              files={"file": ("bpa.png", f, "image/png")},
                              headers=admin_headers, timeout=180)
        assert r.status_code == 200
        lines = r.json()["lines"]
        import re
        norm = [re.sub(r"\s+", " ", l.strip().lower()) for l in lines]
        assert len(norm) == len(set(norm)), f"Duplicate lines detected: {lines}"


class TestVerifyTokenAccuracy:
    def test_verify_pass_and_fail(self, admin_headers, scaffold):
        page_id = scaffold["page_id"]
        # First, discover what OCR reads on the BPA image so we can pick a param
        # that should PASS (present) and one that FAILS.
        with open(BPA_IMAGE, "rb") as f:
            ocr = requests.post(f"{API}/ocr/extract",
                                files={"file": ("bpa.png", f, "image/png")},
                                headers=admin_headers, timeout=180).json()
        rows = ocr["rows"]
        assert rows, "Need at least one OCR row"

        # Pick a row with numeric value + unit if possible
        pass_row = None
        for row in rows:
            if row["value"] and row["unit"]:
                pass_row = row
                break
        if not pass_row:
            pass_row = rows[0]

        # Create a param that should PASS
        p1 = requests.post(f"{API}/pages/{page_id}/parameters",
                           json={"name": pass_row["name"], "value": pass_row["value"], "unit": pass_row["unit"]},
                           headers=admin_headers)
        assert p1.status_code == 200, p1.text

        # Create a param that should FAIL (bogus)
        p2 = requests.post(f"{API}/pages/{page_id}/parameters",
                           json={"name": "TEST_BogusSpeed", "value": "999999", "unit": "rpm"},
                           headers=admin_headers)
        assert p2.status_code == 200

        # Verify
        with open(BPA_IMAGE, "rb") as f:
            v = requests.post(f"{API}/pages/{page_id}/verify",
                              files={"file": ("bpa.png", f, "image/png")},
                              headers=admin_headers, timeout=180)
        assert v.status_code == 200, v.text
        data = v.json()
        assert data["total"] == 2
        # bogus param must FAIL - passed should be exactly 1 (only the real one)
        results_by_name = {r["name"]: r for r in data["results"]}
        assert results_by_name["TEST_BogusSpeed"]["status"] == "fail", \
            f"Bogus value 999999 should not match: {data}"
        assert results_by_name[pass_row["name"]]["status"] == "pass", \
            f"Real param should pass. row={pass_row} data={data}"

    def test_no_false_positive_substring_match(self, admin_headers, scaffold):
        """A stored value like '50' should FAIL when OCR only contains '150' (bug guard)."""
        page_id = scaffold["page_id"]
        # Read OCR
        with open(BPA_IMAGE, "rb") as f:
            ocr = requests.post(f"{API}/ocr/extract",
                                files={"file": ("bpa.png", f, "image/png")},
                                headers=admin_headers, timeout=180).json()
        tokens = " ".join(ocr["lines"]).lower().split()

        # Find a token like "150" or "-10" then try a substring not present as its own token
        needle_value = None
        for t in tokens:
            core = t.strip(":-,")
            if core.isdigit() and len(core) >= 3:
                # try last 2 digits e.g. "50" from "150"
                sub = core[-2:]
                if sub not in [x.strip(":-,mnrpm/") for x in tokens] and sub != core:
                    needle_value = sub
                    break
        if needle_value is None:
            pytest.skip("Could not construct substring test from OCR tokens")

        # Create parameter with the substring value and a matching-ish unit
        param = requests.post(f"{API}/pages/{page_id}/parameters",
                              json={"name": "TEST_Substring", "value": needle_value, "unit": ""},
                              headers=admin_headers)
        assert param.status_code == 200
        pid = param.json()["id"]

        # Clean up other params to isolate this test
        # Just verify
        with open(BPA_IMAGE, "rb") as f:
            v = requests.post(f"{API}/pages/{page_id}/verify",
                              files={"file": ("bpa.png", f, "image/png")},
                              headers=admin_headers, timeout=180)
        assert v.status_code == 200
        data = v.json()
        sub_result = next(r for r in data["results"] if r["parameter_id"] == pid)
        assert sub_result["status"] == "fail", \
            f"Substring '{needle_value}' should not falsely match longer token. tokens={tokens} result={sub_result}"
