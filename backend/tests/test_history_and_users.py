"""Backend tests for the new features:
- OCR de-duplication
- Verification history logging (photo_data, user_name, role visibility)
- Role-based visibility (admin sees all; operator sees own only)
- Team admin endpoints /api/users (CRUD, forbid non-admin, cannot delete self)
- Delete verification log
- Register returns token + role='operator'; login returns role
"""
import os
import uuid
import pytest
import requests

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
API = f"{BASE_URL}/api"
OCR_IMAGE = "/tmp/machine_screen.png"

ADMIN_EMAIL = "admin@machinedb.io"
ADMIN_PASSWORD = "admin123"


def _bearer(token):
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture(scope="module")
def admin_token():
    r = requests.post(f"{API}/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    assert r.status_code == 200, r.text
    data = r.json()
    assert data.get("role") == "admin", f"Admin login missing role, got: {data}"
    assert data.get("token")
    return data["token"]


@pytest.fixture(scope="module")
def admin_headers(admin_token):
    return _bearer(admin_token)


@pytest.fixture(scope="module")
def operator_account():
    email = f"op_{uuid.uuid4().hex[:8]}@shop.io"
    password = "Passw0rd!"
    r = requests.post(f"{API}/auth/register",
                      json={"email": email, "password": password, "name": "Op User"})
    assert r.status_code == 200, r.text
    data = r.json()
    # role must be operator, and register must return token
    assert data.get("role") == "operator", f"Registered role should be operator, got {data}"
    assert data.get("token"), f"Register must return token, got {data}"
    return {"email": email, "password": password, "token": data["token"], "id": data["id"]}


# ---------- Registration / roles ----------
class TestRoles:
    def test_register_creates_operator_with_token(self, operator_account):
        assert operator_account["token"]
        # also login should return role
        r = requests.post(f"{API}/auth/login",
                          json={"email": operator_account["email"], "password": operator_account["password"]})
        assert r.status_code == 200
        data = r.json()
        assert data["role"] == "operator"
        assert data["token"]

    def test_admin_login_returns_role(self, admin_token):
        r = requests.post(f"{API}/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
        assert r.status_code == 200
        assert r.json()["role"] == "admin"


# ---------- Helper: create machine/recipe/page/params as admin ----------
@pytest.fixture(scope="module")
def admin_page(admin_headers):
    m = requests.post(f"{API}/machines", json={"name": f"TEST_M_{uuid.uuid4().hex[:6]}"}, headers=admin_headers).json()
    r = requests.post(f"{API}/machines/{m['id']}/recipes", json={"name": "TEST_R"}, headers=admin_headers).json()
    p = requests.post(f"{API}/recipes/{r['id']}/pages", json={"name": "TEST_P"}, headers=admin_headers).json()
    for name, val, unit in [("Length", "200", "mm"), ("Pressure", "9.9", "bar")]:
        assert requests.post(f"{API}/pages/{p['id']}/parameters",
                             json={"name": name, "value": val, "unit": unit},
                             headers=admin_headers).status_code == 200
    yield {"machine_id": m["id"], "recipe_id": r["id"], "page_id": p["id"]}
    # cleanup - cascading delete
    requests.delete(f"{API}/machines/{m['id']}", headers=admin_headers)


# ---------- OCR de-dup ----------
class TestOCRDedup:
    def test_ocr_extract_unique_lines(self, admin_headers):
        with open(OCR_IMAGE, "rb") as f:
            r = requests.post(f"{API}/ocr/extract",
                              files={"file": ("screen.png", f, "image/png")},
                              headers=admin_headers, timeout=120)
        assert r.status_code == 200, r.text
        lines = r.json()["lines"]
        # Normalize like backend does
        import re
        norm = [re.sub(r"\s+", " ", str(l).strip().lower()) for l in lines]
        assert len(norm) == len(set(norm)), f"Duplicate lines returned: {lines}"

    def test_verify_ocr_lines_unique(self, admin_headers, admin_page):
        with open(OCR_IMAGE, "rb") as f:
            r = requests.post(f"{API}/pages/{admin_page['page_id']}/verify",
                              files={"file": ("screen.png", f, "image/png")},
                              headers=admin_headers, timeout=120)
        assert r.status_code == 200, r.text
        data = r.json()
        lines = data.get("ocr_lines", [])
        import re
        norm = [re.sub(r"\s+", " ", str(l).strip().lower()) for l in lines]
        assert len(norm) == len(set(norm)), f"Duplicate ocr_lines in verify: {lines}"


# ---------- History logging ----------
class TestHistory:
    def test_admin_verify_creates_log_with_photo(self, admin_headers, admin_page):
        # Perform verify to ensure at least one admin log exists
        with open(OCR_IMAGE, "rb") as f:
            v = requests.post(f"{API}/pages/{admin_page['page_id']}/verify",
                              files={"file": ("screen.png", f, "image/png")},
                              headers=admin_headers, timeout=120)
        assert v.status_code == 200
        r = requests.get(f"{API}/verifications", headers=admin_headers)
        assert r.status_code == 200
        logs = r.json()
        assert len(logs) >= 1
        latest = logs[0]
        # verify shape
        for key in ["user_name", "machine_name", "recipe_name", "page_name",
                    "passed", "total", "results", "photo_data", "created_at", "id"]:
            assert key in latest, f"missing {key} in log: {latest.keys()}"
        assert latest["photo_data"] is not None
        assert latest["photo_data"].startswith("data:image/")
        # no _id, no expires
        assert "_id" not in latest
        assert "expires_at" not in latest
        assert "photo_expires_at" not in latest

    def test_operator_only_sees_own(self, admin_headers, operator_account, admin_page):
        # ensure admin log exists
        with open(OCR_IMAGE, "rb") as f:
            requests.post(f"{API}/pages/{admin_page['page_id']}/verify",
                          files={"file": ("screen.png", f, "image/png")},
                          headers=admin_headers, timeout=120)
        op_headers = _bearer(operator_account["token"])
        r = requests.get(f"{API}/verifications", headers=op_headers)
        assert r.status_code == 200
        logs = r.json()
        # operator hasn't run any verify yet -> should be empty (they can't see admin's)
        for log in logs:
            assert log["user_email"] == operator_account["email"], \
                f"Operator seeing others' log: {log}"

    def test_admin_sees_all(self, admin_headers, operator_account):
        # Admin retrieval should return at least the admin logs
        r = requests.get(f"{API}/verifications", headers=admin_headers)
        assert r.status_code == 200
        logs = r.json()
        emails = {l.get("user_email") for l in logs}
        assert ADMIN_EMAIL in emails

    def test_delete_verification_by_owner(self, admin_headers, admin_page):
        # create a fresh log then delete it
        with open(OCR_IMAGE, "rb") as f:
            requests.post(f"{API}/pages/{admin_page['page_id']}/verify",
                          files={"file": ("screen.png", f, "image/png")},
                          headers=admin_headers, timeout=120)
        logs = requests.get(f"{API}/verifications", headers=admin_headers).json()
        log_id = logs[0]["id"]
        r = requests.delete(f"{API}/verifications/{log_id}", headers=admin_headers)
        assert r.status_code == 200
        # Confirm gone
        logs2 = requests.get(f"{API}/verifications", headers=admin_headers).json()
        assert not any(l["id"] == log_id for l in logs2)


# ---------- Team admin endpoints ----------
class TestTeam:
    def test_operator_cannot_list_users(self, operator_account):
        r = requests.get(f"{API}/users", headers=_bearer(operator_account["token"]))
        assert r.status_code == 403

    def test_operator_cannot_create_user(self, operator_account):
        r = requests.post(f"{API}/users",
                         json={"email": "x@y.com", "password": "aa", "name": "n", "role": "operator"},
                         headers=_bearer(operator_account["token"]))
        assert r.status_code == 403

    def test_operator_cannot_delete_user(self, operator_account):
        r = requests.delete(f"{API}/users/{operator_account['id']}",
                            headers=_bearer(operator_account["token"]))
        assert r.status_code == 403

    def test_admin_list_users(self, admin_headers, operator_account):
        r = requests.get(f"{API}/users", headers=admin_headers)
        assert r.status_code == 200
        users = r.json()
        emails = [u["email"] for u in users]
        assert ADMIN_EMAIL in emails
        assert operator_account["email"] in emails

    def test_admin_create_and_delete_user(self, admin_headers):
        email = f"team_{uuid.uuid4().hex[:6]}@shop.io"
        r = requests.post(f"{API}/users",
                          json={"email": email, "password": "Passw0rd!", "name": "TeamUser", "role": "operator"},
                          headers=admin_headers)
        assert r.status_code == 200, r.text
        u = r.json()
        assert u["email"] == email
        assert u["role"] == "operator"
        assert "id" in u
        uid = u["id"]
        # Delete
        d = requests.delete(f"{API}/users/{uid}", headers=admin_headers)
        assert d.status_code == 200
        # Confirm gone
        users = requests.get(f"{API}/users", headers=admin_headers).json()
        assert email not in [x["email"] for x in users]

    def test_admin_cannot_delete_self(self, admin_headers):
        # Fetch admin id
        me = requests.get(f"{API}/auth/me", headers=admin_headers).json()
        r = requests.delete(f"{API}/users/{me['id']}", headers=admin_headers)
        assert r.status_code == 400

    def test_admin_create_with_invalid_role(self, admin_headers):
        r = requests.post(f"{API}/users",
                          json={"email": f"bad_{uuid.uuid4().hex[:6]}@x.io",
                                "password": "aa", "name": "n", "role": "superuser"},
                          headers=admin_headers)
        assert r.status_code == 400


# ---------- Cleanup operator account (not admin) ----------
def test_zz_cleanup_operator(operator_account):
    """Delete the temporary operator account via admin."""
    r = requests.post(f"{API}/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    if r.status_code != 200:
        pytest.skip("admin login failed")
    admin_headers = _bearer(r.json()["token"])
    # find operator id
    users = requests.get(f"{API}/users", headers=admin_headers).json()
    op = next((u for u in users if u["email"] == operator_account["email"]), None)
    if op:
        requests.delete(f"{API}/users/{op['id']}", headers=admin_headers)
