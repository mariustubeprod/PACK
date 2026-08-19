from dotenv import load_dotenv
from pathlib import Path

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

import os
import uuid
import base64
import logging
import subprocess
from datetime import datetime, timezone, timedelta
from typing import List, Optional

from fastapi import FastAPI, APIRouter, Depends, HTTPException, UploadFile, File, Form, Response
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field

from auth import auth_router, init_auth, seed_admin, get_current_user, hash_password
from ocr_service import run_ocr_on_bytes, run_ocr_structured, compare_parameters, extract_timestamps, parse_timestamp, extract_hmi_report, extract_page_name, _normalize_name
from equipment_service import compute_metrics, build_masterfile, to_seconds

mongo_url = os.environ["MONGO_URL"]
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ["DB_NAME"]]

app = FastAPI()

# ---------- CORS Middleware ----------
app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

api_router = APIRouter(prefix="/api")

init_auth(db)


def now_iso():
    return datetime.now(timezone.utc).isoformat()


def new_id():
    return str(uuid.uuid4())


async def require_admin(user: dict = Depends(get_current_user)):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    return user


PHOTO_RETENTION = timedelta(days=30)
LOG_RETENTION = timedelta(days=90)


# ---------- Models ----------
class MachineCreate(BaseModel):
    name: str
    description: Optional[str] = ""
    image_url: Optional[str] = ""


class MachineUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    image_url: Optional[str] = None


class RecipeCreate(BaseModel):
    name: str


class RecipeUpdate(BaseModel):
    name: str


class PageCreate(BaseModel):
    name: str


class ParameterCreate(BaseModel):
    name: str
    value: str
    unit: Optional[str] = ""


class ParameterUpdate(BaseModel):
    name: Optional[str] = None
    value: Optional[str] = None
    unit: Optional[str] = None


class VerifyInput(BaseModel):
    ocr_lines: List[str]


class UserCreate(BaseModel):
    email: str
    password: str
    name: str
    role: str = "operator"


# ---------- Ownership helpers ----------
async def get_machine_or_404(machine_id: str, user: dict):
    query = {"id": machine_id} if user.get("role") == "admin" else {"id": machine_id}
    m = await db.machines.find_one(query, {"_id": 0})
    if not m:
        raise HTTPException(status_code=404, detail="Machine not found")
    return m


async def get_recipe_or_404(recipe_id: str, user: dict):
    r = await db.recipes.find_one({"id": recipe_id}, {"_id": 0})
    if not r:
        raise HTTPException(status_code=404, detail="Recipe not found")
    await get_machine_or_404(r["machine_id"], user)
    return r


async def get_page_or_404(page_id: str, user: dict):
    p = await db.pages.find_one({"id": page_id}, {"_id": 0})
    if not p:
        raise HTTPException(status_code=404, detail="Page not found")
    await get_recipe_or_404(p["recipe_id"], user)
    return p


# ---------- Machines ----------
@api_router.get("/machines")
async def list_machines(user: dict = Depends(get_current_user)):
    query = {}
    machines = await db.machines.find(query, {"_id": 0}).sort("created_at", 1).to_list(1000)
    for m in machines:
        m["recipe_count"] = await db.recipes.count_documents({"machine_id": m["id"]})
    return machines


@api_router.post("/machines")
async def create_machine(data: MachineCreate, admin: dict = Depends(require_admin)):
    doc = {
        "id": new_id(),
        "owner_id": admin["id"],
        "name": data.name,
        "description": data.description or "",
        "image_url": data.image_url or "",
        "created_at": now_iso(),
    }
    await db.machines.insert_one(doc)
    doc.pop("_id", None)
    doc["recipe_count"] = 0
    return doc


@api_router.get("/machines/{machine_id}")
async def get_machine(machine_id: str, user: dict = Depends(get_current_user)):
    return await get_machine_or_404(machine_id, user)


@api_router.put("/machines/{machine_id}")
async def update_machine(machine_id: str, data: MachineUpdate, admin: dict = Depends(require_admin)):
    await get_machine_or_404(machine_id, admin)
    update = {k: v for k, v in data.model_dump().items() if v is not None}
    if update:
        await db.machines.update_one({"id": machine_id}, {"$set": update})
    return await get_machine_or_404(machine_id, admin)


@api_router.delete("/machines/{machine_id}")
async def delete_machine(machine_id: str, admin: dict = Depends(require_admin)):
    await get_machine_or_404(machine_id, admin)
    recipes = await db.recipes.find({"machine_id": machine_id}, {"_id": 0, "id": 1}).to_list(1000)
    recipe_ids = [r["id"] for r in recipes]
    pages = await db.pages.find({"recipe_id": {"$in": recipe_ids}}, {"_id": 0, "id": 1}).to_list(10000)
    page_ids = [p["id"] for p in pages]
    await db.parameters.delete_many({"page_id": {"$in": page_ids}})
    await db.pages.delete_many({"recipe_id": {"$in": recipe_ids}})
    await db.recipes.delete_many({"machine_id": machine_id})
    await db.machines.delete_one({"id": machine_id})
    return {"ok": True}


# ---------- Recipes ----------
@api_router.get("/machines/{machine_id}/recipes")
async def list_recipes(machine_id: str, user: dict = Depends(get_current_user)):
    await get_machine_or_404(machine_id, user)
    recipes = await db.recipes.find({"machine_id": machine_id}, {"_id": 0}).sort("created_at", 1).to_list(1000)
    for r in recipes:
        r["page_count"] = await db.pages.count_documents({"recipe_id": r["id"]})
    return recipes


@api_router.post("/machines/{machine_id}/recipes")
async def create_recipe(machine_id: str, data: RecipeCreate, admin: dict = Depends(require_admin)):
    await get_machine_or_404(machine_id, admin)
    doc = {"id": new_id(), "machine_id": machine_id, "name": data.name, "created_at": now_iso()}
    await db.recipes.insert_one(doc)
    doc.pop("_id", None)
    doc["page_count"] = 0
    return doc


@api_router.get("/recipes/{recipe_id}")
async def get_recipe(recipe_id: str, user: dict = Depends(get_current_user)):
    r = await get_recipe_or_404(recipe_id, user)
    r["machine"] = await get_machine_or_404(r["machine_id"], user)
    return r


@api_router.put("/recipes/{recipe_id}")
async def update_recipe(recipe_id: str, data: RecipeUpdate, admin: dict = Depends(require_admin)):
    recipe = await db.recipes.find_one({"id": recipe_id}, {"_id": 0})
    if not recipe:
        raise HTTPException(status_code=404, detail="Recipe not found")
    await db.recipes.update_one({"id": recipe_id}, {"$set": {"name": data.name}})
    return await db.recipes.find_one({"id": recipe_id}, {"_id": 0})


@api_router.post("/recipes/{recipe_id}/duplicate")
async def duplicate_recipe(recipe_id: str, admin: dict = Depends(require_admin)):
    original = await db.recipes.find_one({"id": recipe_id}, {"_id": 0})
    if not original:
        raise HTTPException(status_code=404, detail="Recipe not found")
    
    new_recipe_id = str(uuid.uuid4())
    new_recipe = {
        "id": new_recipe_id,
        "machine_id": original["machine_id"],
        "name": f"[Copy] {original['name']}",
        "created_at": now_iso()
    }
    await db.recipes.insert_one(new_recipe)
    
    pages = await db.pages.find({"recipe_id": recipe_id}, {"_id": 0}).to_list(None)
    for p in pages:
        old_page_id = p["id"]
        new_page_id = str(uuid.uuid4())
        new_page = {
            "id": new_page_id,
            "recipe_id": new_recipe_id,
            "name": p["name"]
        }
        await db.pages.insert_one(new_page)
        
        params = await db.parameters.find({"page_id": old_page_id}, {"_id": 0}).to_list(None)
        for pm in params:
            new_param = {
                "id": str(uuid.uuid4()),
                "page_id": new_page_id,
                "name": pm["name"],
                "value": pm["value"],
                "unit": pm.get("unit", "")
            }
            await db.parameters.insert_one(new_param)
            
    return await db.recipes.find_one({"id": new_recipe_id}, {"_id": 0})


@api_router.delete("/recipes/{recipe_id}")
async def delete_recipe(recipe_id: str, admin: dict = Depends(require_admin)):
    await get_recipe_or_404(recipe_id, admin)
    pages = await db.pages.find({"recipe_id": recipe_id}, {"_id": 0, "id": 1}).to_list(10000)
    page_ids = [p["id"] for p in pages]
    await db.parameters.delete_many({"page_id": {"$in": page_ids}})
    await db.pages.delete_many({"recipe_id": recipe_id})
    await db.recipes.delete_one({"id": recipe_id})
    return {"ok": True}


# ---------- Pages ----------
@api_router.get("/recipes/{recipe_id}/pages")
async def list_pages(recipe_id: str, user: dict = Depends(get_current_user)):
    await get_recipe_or_404(recipe_id, user)
    pages = await db.pages.find({"recipe_id": recipe_id}, {"_id": 0}).sort("created_at", 1).to_list(1000)
    for p in pages:
        params = await db.parameters.find({"page_id": p["id"]}, {"_id": 0}).sort("created_at", 1).to_list(1000)
        p["parameters"] = params
    return pages


@api_router.post("/recipes/{recipe_id}/pages")
async def create_page(recipe_id: str, data: PageCreate, admin: dict = Depends(require_admin)):
    await get_recipe_or_404(recipe_id, admin)
    doc = {"id": new_id(), "recipe_id": recipe_id, "name": data.name, "created_at": now_iso()}
    await db.pages.insert_one(doc)
    doc.pop("_id", None)
    doc["parameters"] = []
    return doc


@api_router.delete("/pages/{page_id}")
async def delete_page(page_id: str, admin: dict = Depends(require_admin)):
    await get_page_or_404(page_id, admin)
    await db.parameters.delete_many({"page_id": page_id})
    await db.pages.delete_one({"id": page_id})
    return {"ok": True}


# ---------- Parameters ----------
@api_router.post("/pages/{page_id}/parameters")
async def create_parameter(page_id: str, data: ParameterCreate, admin: dict = Depends(require_admin)):
    await get_page_or_404(page_id, admin)
    doc = {
        "id": new_id(),
        "page_id": page_id,
        "name": data.name,
        "value": data.value,
        "unit": data.unit or "",
        "created_at": now_iso(),
    }
    await db.parameters.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api_router.put("/parameters/{parameter_id}")
async def update_parameter(parameter_id: str, data: ParameterUpdate, admin: dict = Depends(require_admin)):
    param = await db.parameters.find_one({"id": parameter_id}, {"_id": 0})
    if not param:
        raise HTTPException(status_code=404, detail="Parameter not found")
    await get_page_or_404(param["page_id"], admin)
    update = {k: v for k, v in data.model_dump().items() if v is not None}
    if update:
        await db.parameters.update_one({"id": parameter_id}, {"$set": update})
    return await db.parameters.find_one({"id": parameter_id}, {"_id": 0})


@api_router.delete("/parameters/{parameter_id}")
async def delete_parameter(parameter_id: str, admin: dict = Depends(require_admin)):
    param = await db.parameters.find_one({"id": parameter_id}, {"_id": 0})
    if not param:
        raise HTTPException(status_code=404, detail="Parameter not found")
    await get_page_or_404(param["page_id"], admin)
    await db.parameters.delete_one({"id": parameter_id})
    return {"ok": True}


# ---------- 1. PREVIEW (Fluid, rapid, motoraș blocat ca să nu sară) ----------
@api_router.get("/preview-arducam")
async def preview_arducam(user: dict = Depends(get_current_user)):
    try:
        process = subprocess.run(
            [
                "rpicam-still", 
                "-t", "1", 
                "-n", 
                "--width", "640", 
                "--height", "480", 
                "--immediate", 
                "--autofocus-mode", "manual",  # Oprim motorașul complet pentru preview
                "--lens-position", "3.0",      # Poziție fixă a lentilei (Ajustează 2.0, 3.0, 4.0 etc.)
                "--quality", "20", 
                "-o", "-"
            ],
            capture_output=True,
            check=True
        )
        return Response(content=process.stdout, media_type="image/jpeg")
    except Exception as e:
        logger.exception("Eroare la preview Arducam")
        raise HTTPException(status_code=500, detail="Preview indisponibil")


# ---------- OCR ----------
@api_router.post("/ocr/extract")
async def ocr_extract(file: UploadFile = File(...), user: dict = Depends(get_current_user)):
    image_bytes = await file.read()
    try:
        lines, rows = run_ocr_structured(image_bytes)
    except Exception as e:
        logger.exception("OCR failed")
        raise HTTPException(status_code=500, detail=f"OCR failed: {str(e)}")
    return {"lines": lines, "rows": rows}


# ---------- 2. VERIFICARE OCR (Lentă, Focus HD perfect pentru citire) ----------
@api_router.post("/pages/{page_id}/verify-arducam")
async def verify_page_arducam(page_id: str, user: dict = Depends(get_current_user)):
    page = await get_page_or_404(page_id, user)
    recipe = await db.recipes.find_one({"id": page["recipe_id"]}, {"_id": 0})
    machine = await db.machines.find_one({"id": recipe["machine_id"]}, {"_id": 0}) if recipe else None
    params = await db.parameters.find({"page_id": page_id}, {"_id": 0}).sort("created_at", 1).to_list(1000)

    # 1. Poză de înaltă calitate, setată special pentru ecrane luminoase și mână liberă
    try:
        process = subprocess.run(
            [
                "rpicam-still", 
                "-t", "2500",                  # Îi dăm 2.5 secunde să găsească focusul perfect
                "-n", 
                "--width", "1920", 
                "--height", "1080", 
                "--autofocus-mode", "auto", 
                "--autofocus-range", "macro",  # Obligă lentila să caute claritatea de aproape
                "--exposure", "sport",         # ANTI-TREMUR: îngheață imaginea chiar dacă miști aparatul
                "--ev", "-1",                  # ANTI-ORBIRE: întunecă poza ca să compenseze lumina HMI-ului
                "--sharpness", "1.5",          # Ascute marginile literelor pentru OCR
                "--contrast", "1.2",           # Separă mai bine textul de fundal
                "-o", "-"
            ],
            capture_output=True,
            check=True
        )
        image_bytes = process.stdout
    except subprocess.CalledProcessError as e:
        logger.exception("Eroare la captura cu Arducam")
        raise HTTPException(status_code=500, detail="Camera nu a putut face poza. Verifică conexiunea.")

    # 2. Rulăm OCR-ul pe poza clară
    try:
        lines = run_ocr_on_bytes(image_bytes)
    except Exception as e:
        logger.exception("OCR failed")
        raise HTTPException(status_code=500, detail=f"OCR failed: {str(e)}")
    
    outcome = compare_parameters(lines, params)

    # 4. Salvăm istoricul
    now = datetime.now(timezone.utc)
    photo_data = f"data:image/jpeg;base64,{base64.b64encode(image_bytes).decode('ascii')}"
    
    log = {
        "id": new_id(),
        "user_id": user["id"],
        "user_name": user.get("name", ""),
        "user_email": user.get("email", ""),
        "machine_id": machine["id"] if machine else None,
        "machine_name": machine["name"] if machine else "",
        "recipe_id": recipe["id"] if recipe else None,
        "recipe_name": recipe["name"] if recipe else "",
        "page_id": page_id,
        "page_name": page["name"],
        "passed": outcome["passed"],
        "total": outcome["total"],
        "all_pass": outcome["all_pass"],
        "results": outcome["results"],
        "ocr_lines": outcome["ocr_lines"],
        "photo_data": photo_data,
        "created_at": now.isoformat(),
        "photo_expires_at": now + PHOTO_RETENTION,
        "expires_at": now + LOG_RETENTION,
    }
    await db.verifications.insert_one(log)
    return outcome


@api_router.get("/verifications")
async def list_verifications(user: dict = Depends(get_current_user)):
    now = datetime.now(timezone.utc)
    await db.verifications.update_many(
        {"photo_expires_at": {"$lte": now}, "photo_data": {"$ne": None}},
        {"$set": {"photo_data": None}},
    )
    query = {} if user.get("role") == "admin" else {"user_id": user["id"]}
    logs = await db.verifications.find(
        query, {"_id": 0, "photo_expires_at": 0, "expires_at": 0}
    ).sort("created_at", -1).to_list(500)
    return logs


@api_router.delete("/verifications/{log_id}")
async def delete_verification(log_id: str, user: dict = Depends(get_current_user)):
    log = await db.verifications.find_one({"id": log_id}, {"_id": 0, "user_id": 1})
    if not log:
        raise HTTPException(status_code=404, detail="Log not found")
    if user.get("role") != "admin" and log["user_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Not allowed")
    await db.verifications.delete_one({"id": log_id})
    return {"ok": True}


# ---------- Users (admin) ----------
def _serialize_user(u: dict) -> dict:
    return {
        "id": str(u["_id"]),
        "email": u["email"],
        "name": u.get("name", ""),
        "role": u.get("role", "operator"),
        "created_at": u.get("created_at", ""),
    }


@api_router.get("/users")
async def list_users(admin: dict = Depends(require_admin)):
    users = await db.users.find({}).sort("created_at", 1).to_list(1000)
    return [_serialize_user(u) for u in users]


@api_router.post("/users")
async def create_user(data: UserCreate, admin: dict = Depends(require_admin)):
    email = data.email.lower().strip()
    if data.role not in ("admin", "operator"):
        raise HTTPException(status_code=400, detail="Role must be admin or operator")
    existing = await db.users.find_one({"email": email})
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")
    doc = {
        "email": email,
        "password_hash": hash_password(data.password),
        "name": data.name,
        "role": data.role,
        "created_at": now_iso(),
    }
    res = await db.users.insert_one(doc)
    doc["_id"] = res.inserted_id
    return _serialize_user(doc)


@api_router.delete("/users/{user_id}")
async def delete_user(user_id: str, admin: dict = Depends(require_admin)):
    if user_id == admin["id"]:
        raise HTTPException(status_code=400, detail="You cannot delete your own account")
    from bson import ObjectId
    try:
        oid = ObjectId(user_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid user id")
    res = await db.users.delete_one({"_id": oid})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="User not found")
    return {"ok": True}


@api_router.get("/")
async def root():
    return {"message": "Machine Recipe DB API"}


# ============================================================================
# NEW FEATURE — Timestamp OCR, equipment metrics & Masterfile Excel
# ============================================================================
class ConsumableItem(BaseModel):
    name: str
    value: str = ""


class EquipmentReadingCreate(BaseModel):
    equipment_id: str
    equipment_name: Optional[str] = ""
    uptime: str = "00:00:00"
    downtime: str = "00:00:00"
    failures: int = 0
    mtbf: Optional[str] = ""
    mttr: Optional[str] = ""
    efficiency: Optional[float] = None
    bags: Optional[int] = None
    cases: Optional[int] = None


# ---------- STEP 1: Strict timestamp OCR endpoint ----------
@api_router.post("/ocr/timestamps")
async def ocr_timestamps(file: UploadFile = File(...), user: dict = Depends(get_current_user)):
    image_bytes = await file.read()
    try:
        timestamps = extract_timestamps(image_bytes)
    except Exception as e:
        logger.exception("Timestamp OCR failed")
        raise HTTPException(status_code=500, detail=f"OCR failed: {str(e)}")
    return {"timestamps": timestamps, "count": len(timestamps)}


# ---------- STEP 1b: One-shot HMI reader (auto-fill everything from a photo) ----------
@api_router.post("/equipment/analyze")
async def analyze_hmi(
    file: UploadFile = File(...),
    equipment_name: str = Form(""),
    equipment_id: str = Form(""),
    user: dict = Depends(get_current_user),
):
    image_bytes = await file.read()
    try:
        report = extract_hmi_report(image_bytes)
    except Exception as e:
        logger.exception("HMI analyze failed")
        raise HTTPException(status_code=500, detail=f"OCR failed: {str(e)}")
    metrics = compute_metrics(
        report["uptime"] or "00:00:00",
        report["downtime"] or "00:00:00",
        report["failures"],
        mtbf=report["mtbf"],
        mttr=report["mttr"],
        efficiency=report["efficiency"],
    )
    return {
        "equipment_id": equipment_id,
        "equipment_name": equipment_name,
        "uptime": report["uptime"],
        "downtime": report["downtime"],
        "mtbf": report["mtbf"],
        "mttr": report["mttr"],
        "efficiency": report["efficiency"],
        "failures": report["failures"],
        "bags": report["bags"],
        "cases": report["cases"],
        "timestamps": report["timestamps"],
        "fields": report["fields"],
        "metrics": metrics,
    }


# ---------- Recipe verification by PHOTO (with page-name check) ----------
@api_router.post("/pages/{page_id}/verify-photo")
async def verify_page_photo(page_id: str, file: UploadFile = File(...),
                            user: dict = Depends(get_current_user)):
    page = await get_page_or_404(page_id, user)
    params = await db.parameters.find({"page_id": page_id}, {"_id": 0}).sort("created_at", 1).to_list(1000)

    image_bytes = await file.read()
    try:
        info = extract_page_name(image_bytes)
    except Exception as e:
        logger.exception("Page-name OCR failed")
        raise HTTPException(status_code=500, detail=f"OCR failed: {str(e)}")

    recipe = await db.recipes.find_one({"id": page["recipe_id"]}, {"_id": 0})
    expected_recipe = recipe["name"] if recipe else ""
    detected_recipe = info.get("recipe", "")

    detected = info.get("page_name", "")
    expected = page["name"]
    if detected and _normalize_name(detected) != _normalize_name(expected):
        return {
            "match": False,
            "reason": "page",
            "detected_page": detected,
            "expected_page": expected,
            "detected_recipe": detected_recipe,
            "expected_recipe": expected_recipe,
            "path": info.get("path", []),
            "message": (f"Wrong page on the equipment: the photo shows '{detected}', "
                        f"but you are verifying '{expected}'. Please switch the equipment "
                        f"to the '{expected}' page and take the photo again."),
        }

    # Recipe name must correspond, CASE-SENSITIVE (only OCR's dropped spaces are tolerated).
    def _cs(v):
        return "".join((v or "").split())

    if detected_recipe and expected_recipe and _cs(detected_recipe) != _cs(expected_recipe):
        return {
            "match": False,
            "reason": "recipe",
            "detected_page": detected,
            "expected_page": expected,
            "detected_recipe": detected_recipe,
            "expected_recipe": expected_recipe,
            "path": info.get("path", []),
            "message": (f"Wrong recipe on the equipment: the photo shows recipe "
                        f"'{detected_recipe}', but you are verifying recipe "
                        f"'{expected_recipe}'. Load the correct recipe (case-sensitive) and retry."),
        }

    try:
        lines = run_ocr_on_bytes(image_bytes)
    except Exception as e:
        logger.exception("OCR failed")
        raise HTTPException(status_code=500, detail=f"OCR failed: {str(e)}")
    outcome = compare_parameters(lines, params)
    outcome["match"] = True
    outcome["detected_page"] = detected
    outcome["expected_page"] = expected
    outcome["detected_recipe"] = detected_recipe
    outcome["expected_recipe"] = expected_recipe
    outcome["recipe"] = detected_recipe
    return outcome


# ---------- STEP 2: Equipment readings + computed metrics ----------
@api_router.post("/equipment/readings")
async def create_equipment_reading(data: EquipmentReadingCreate, user: dict = Depends(get_current_user)):
    metrics = compute_metrics(
        data.uptime, data.downtime, data.failures,
        mtbf=data.mtbf, mttr=data.mttr, efficiency=data.efficiency,
    )
    doc = {
        "id": new_id(),
        "equipment_id": data.equipment_id,
        "equipment_name": data.equipment_name or data.equipment_id,
        "user_id": user["id"],
        "raw_uptime": data.uptime,
        "raw_downtime": data.downtime,
        "bags": data.bags,
        "cases": data.cases,
        "metrics": metrics,
        "status": metrics["status"],
        "created_at": now_iso(),
    }
    await db.equipment_readings.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api_router.get("/equipment/readings")
async def list_equipment_readings(user: dict = Depends(get_current_user)):
    rows = await db.equipment_readings.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return rows


@api_router.delete("/equipment/readings/{reading_id}")
async def delete_equipment_reading(reading_id: str, user: dict = Depends(get_current_user)):
    res = await db.equipment_readings.delete_one({"id": reading_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Reading not found")
    return {"ok": True}


# ---------- STEP 3: Dynamic Masterfile Excel download ----------
@api_router.get("/equipment/masterfile")
async def download_masterfile(user: dict = Depends(get_current_user)):
    rows = await db.equipment_readings.find({}, {"_id": 0}).sort("created_at", -1).to_list(5000)
    # Latest reading per equipment_id -> one dynamic 6-column block each.
    latest = {}
    for r in rows:
        eid = r.get("equipment_id")
        if eid and eid not in latest:
            latest[eid] = r
    equipments = [
        {
            "equipment_id": r["equipment_id"],
            "equipment_name": r.get("equipment_name") or r["equipment_id"],
            "metrics": r.get("metrics", {}),
            "consumables": [c for c in [
                {"name": "Bags", "value": str(r["bags"])} if r.get("bags") is not None else None,
                {"name": "Cases", "value": str(r["cases"])} if r.get("cases") is not None else None,
            ] if c],
        }
        for r in latest.values()
    ]
    content = build_masterfile(equipments)
    filename = f"masterfile_{datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')}.xlsx"
    return Response(
        content=content,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ---------- Include Routers ----------
app.include_router(auth_router)
app.include_router(api_router)

logging.basicConfig(level=logging.INFO,
                    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
logger = logging.getLogger(__name__)


@app.on_event("startup")
async def startup():
    await db.users.create_index("email", unique=True)
    await db.login_attempts.create_index("identifier")
    await db.machines.create_index("owner_id")
    await db.recipes.create_index("machine_id")
    await db.pages.create_index("recipe_id")
    await db.parameters.create_index("page_id")
    await db.verifications.create_index("user_id")
    await db.verifications.create_index("expires_at", expireAfterSeconds=0)
    await seed_admin(db)


@app.on_event("shutdown")
async def shutdown():
    client.close()

@api_router.patch("/machines/{machine_id}/order")
async def update_machine_order(machine_id: str, data: dict, current_user: dict = Depends(get_current_user)):
    new_order = data.get("order")
    
    result = await db.machines.update_one(
        {"id": machine_id},
        {"$set": {"order": new_order}}
    )
    
    if result.matched_count == 0:
        try:
            result = await db.machines.update_one(
                {"_id": machine_id},
                {"$set": {"order": new_order}}
            )
        except Exception:
            pass

    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Machine not found")
        
    return {"message": "Order updated successfully"}
