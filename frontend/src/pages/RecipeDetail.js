import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import api, { formatApiErrorDetail } from "@/lib/api";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Plus, Trash2, ChevronLeft, FileText, Loader2, ScanLine, ShieldCheck, Camera, Check, Pencil, X, ArrowUp, Radio, UploadCloud,
} from "lucide-react";

function parseValue(s) {
  const t = String(s).trim();
  const m = t.match(/^(-?\d[\d.,]*)\s*(.*)$/);
  if (m) return { value: m[1], unit: (m[2] || "").trim() };
  return { value: t, unit: "" };
}

function isValueLine(s) {
  const t = String(s).trim();
  if (/^-?\d/.test(t)) return true;
  if (/^(disabled|enabled|on|off|true|false|yes|no|active|inactive|open|close|closed|none|auto|manual)$/i.test(t)) return true;
  return false;
}

function parseComplete(line) {
  const t = String(line).trim();
  const c = t.indexOf(":");
  if (c > 0) {
    const name = t.slice(0, c).trim();
    const rest = t.slice(c + 1).trim();
    if (name && rest && /\d/.test(rest)) {
      const { value, unit } = parseValue(rest);
      return { name, value, unit };
    }
  }
  const m = t.match(/^([A-Za-z][\w .\-]*?)\s+(-?\d[\d.,]*)\s*([A-Za-z%°/]*)$/);
  if (m) return { name: m[1].trim(), value: m[2], unit: (m[3] || "").trim() };
  return null;
}

function parseOcrRows(lines) {
  const arr = (lines || []).map((l) => String(l).trim()).filter(Boolean);
  const rows = [];
  let i = 0;
  while (i < arr.length) {
    const line = arr[i];
    const comp = parseComplete(line);
    if (comp) { rows.push({ ...comp, keep: true }); i += 1; continue; }
    if (isValueLine(line)) {
      const { value, unit } = parseValue(line);
      rows.push({ name: "", value, unit, keep: false });
      i += 1; continue;
    }
    const next = arr[i + 1];
    if (next !== undefined && !parseComplete(next) && isValueLine(next)) {
      const { value, unit } = parseValue(next);
      rows.push({ name: line, value, unit, keep: true });
      i += 2; continue;
    }
    rows.push({ name: line, value: "", unit: "", keep: false });
    i += 1;
  }
  return rows;
}

export default function RecipeDetail() {
  const { recipeId } = useParams();
  const navigate = useNavigate();
  const [recipe, setRecipe] = useState(null);
  const [pages, setPages] = useState(null);
  const [pageOpen, setPageOpen] = useState(false);
  const [pageName, setPageName] = useState("");
  const [busy, setBusy] = useState(false);

  const [isEditingRecipeName, setIsEditingRecipeName] = useState(false);
  const [recipeNameInput, setRecipeNameInput] = useState("");
  const [showScroll, setShowScroll] = useState(false);

  const load = async () => {
    try {
      const [r, p] = await Promise.all([
        api.get(`/recipes/${recipeId}`),
        api.get(`/recipes/${recipeId}/pages`),
      ]);
      setRecipe(r.data);
      setRecipeNameInput(r.data.name);
      setPages(p.data);
    } catch {
      toast.error("Failed to load recipe");
      navigate("/");
    }
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [recipeId]);

  useEffect(() => {
    const checkScroll = () => {
      setShowScroll(window.scrollY > 300);
    };
    window.addEventListener("scroll", checkScroll);
    return () => window.removeEventListener("scroll", checkScroll);
  }, []);

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const saveRecipeName = async () => {
    if (!recipeNameInput.trim()) {
      toast.error("Recipe name cannot be empty");
      return;
    }
    try {
      const { data } = await api.put(`/recipes/${recipeId}`, { name: recipeNameInput.trim() });
      setRecipe(data);
      setIsEditingRecipeName(false);
      toast.success("Recipe name updated");
    } catch (e) {
      toast.error(formatApiErrorDetail(e.response?.data?.detail) || "Failed to update recipe name");
    }
  };

  const addPage = async () => {
    if (!pageName.trim()) return;
    setBusy(true);
    try {
      await api.post(`/recipes/${recipeId}/pages`, { name: pageName });
      toast.success("Page added");
      setPageName(""); setPageOpen(false); load();
    } catch (e) { toast.error(formatApiErrorDetail(e.response?.data?.detail)); }
    finally { setBusy(false); }
  };

  const deletePage = async (id) => {
    try { await api.delete(`/pages/${id}`); toast.success("Page deleted"); load(); }
    catch { toast.error("Delete failed"); }
  };

  if (!recipe || pages === null)
    return <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;

  return (
    <div className="space-y-8">
      <button data-testid="back-to-machine" onClick={() => navigate(`/machines/${recipe.machine_id}`)}
        className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors">
        <ChevronLeft className="h-4 w-4" /> {recipe.machine?.name || "Machine"}
      </button>

      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div className="space-y-2 flex-1 min-w-[280px]">
          <div className="text-xs font-mono uppercase tracking-widest text-primary">Recipe</div>
          
          {isEditingRecipeName ? (
            <div className="flex items-center gap-2">
              <Input
                value={recipeNameInput}
                onChange={(e) => setRecipeNameInput(e.target.value)}
                className="text-2xl font-black h-12 bg-secondary border-border max-w-lg"
              />
              <Button onClick={saveRecipeName} className="h-12 bg-primary text-white gap-1">
                <Check className="h-4 w-4" /> Save
              </Button>
              <Button variant="ghost" onClick={() => { setIsEditingRecipeName(false); setRecipeNameInput(recipe.name); }} className="h-12">
                <X className="h-4 w-4" />
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-3 group">
              <h1 className="text-4xl font-black tracking-tight" data-testid="recipe-title">{recipe.name}</h1>
              <button
                onClick={() => setIsEditingRecipeName(true)}
                className="opacity-60 hover:opacity-100 transition-opacity p-1 text-muted-foreground hover:text-primary"
                title="Edit recipe name"
              >
                <Pencil className="h-5 w-5" />
              </button>
            </div>
          )}

          <p className="text-muted-foreground">{pages.length} page{pages.length === 1 ? "" : "s"} · unique parameters per page</p>
        </div>

        <Dialog open={pageOpen} onOpenChange={setPageOpen}>
          <DialogTrigger asChild>
            <Button data-testid="add-page-button" className="h-14 px-6 bg-primary hover:bg-primary/90 text-white gap-2">
              <Plus className="h-5 w-5" /> Add Page
            </Button>
          </DialogTrigger>
          <DialogContent className="bg-[#121212] border-border">
            <DialogHeader><DialogTitle>Add page</DialogTitle></DialogHeader>
            <div className="space-y-2 py-2">
              <Label>Page name</Label>
              <Input data-testid="page-name-input" value={pageName} onChange={(e) => setPageName(e.target.value)}
                placeholder="Screen 1 — Motion" className="h-12 bg-secondary border-border" />
            </div>
            <DialogFooter>
              <Button data-testid="save-page-button" onClick={addPage} disabled={busy}
                className="bg-primary hover:bg-primary/90 text-white">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Add page"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {pages.length === 0 ? (
        <div className="border border-dashed border-border p-16 text-center" data-testid="pages-empty">
          <FileText className="h-12 w-12 mx-auto text-muted-foreground/40 mb-4" />
          <p className="text-muted-foreground">No pages yet. Add a page, then fill parameters manually or from a photo.</p>
        </div>
      ) : (
        <div className="space-y-8">
          {pages.map((page, idx) => (
            <PageBlock key={page.id} page={page} index={idx} recipeId={recipeId}
              onChange={load} onDeletePage={deletePage} navigate={navigate} />
          ))}
        </div>
      )}

      {showScroll && (
        <button
          onClick={scrollToTop}
          className="fixed bottom-8 right-8 z-50 p-3 bg-primary hover:bg-primary/90 text-white rounded-full shadow-lg transition-all animate-in fade-in zoom-in duration-300"
          aria-label="Scroll to top"
        >
          <ArrowUp className="h-6 w-6" />
        </button>
      )}
    </div>
  );
}

function PageBlock({ page, index, recipeId, onChange, onDeletePage, navigate }) {
  const [addOpen, setAddOpen] = useState(false);
  const [ocrOpen, setOcrOpen] = useState(false);
  const [form, setForm] = useState({ name: "", value: "", unit: "" });
  const [busy, setBusy] = useState(false);

  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState({ name: "", value: "", unit: "" });

  const addParam = async () => {
    if (!form.name.trim() || !form.value.trim()) { toast.error("Name and value required"); return; }
    setBusy(true);
    try {
      await api.post(`/pages/${page.id}/parameters`, form);
      toast.success("Parameter added");
      setForm({ name: "", value: "", unit: "" }); setAddOpen(false); onChange();
    } catch (e) { toast.error(formatApiErrorDetail(e.response?.data?.detail)); }
    finally { setBusy(false); }
  };

  const deleteParam = async (id) => {
    try { await api.delete(`/parameters/${id}`); toast.success("Parameter deleted"); onChange(); }
    catch { toast.error("Delete failed"); }
  };

  const startEditing = (p) => {
    setEditingId(p.id);
    setEditForm({ name: p.name, value: p.value, unit: p.unit || "" });
  };

  const saveEdit = async (id) => {
    if (!editForm.name.trim() || !editForm.value.trim()) {
      toast.error("Name and value required");
      return;
    }
    try {
      await api.put(`/parameters/${id}`, editForm);
      toast.success("Parameter updated");
      setEditingId(null);
      onChange();
    } catch (e) {
      toast.error(formatApiErrorDetail(e.response?.data?.detail) || "Update failed");
    }
  };

  return (
    <div className="border border-border bg-[#121212]" data-testid={`page-block-${page.id}`}>
      <div className="flex items-center justify-between p-5 border-b border-border bg-[#0f0f0f] flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <span className="h-9 w-9 flex items-center justify-center bg-primary text-white font-mono font-bold text-sm">
            {index + 1}
          </span>
          <div>
            <div className="font-bold tracking-tight">{page.name}</div>
            <div className="text-[11px] font-mono uppercase tracking-widest text-muted-foreground">
              {page.parameters.length} param{page.parameters.length === 1 ? "" : "s"}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button data-testid={`verify-page-${page.id}`} variant="outline"
            onClick={() => navigate(`/recipes/${recipeId}/verify/${page.id}`)}
            className="h-11 gap-2 border-primary/40 text-primary hover:bg-primary/10">
            <ShieldCheck className="h-4 w-4" /> Verify
          </Button>

          <Dialog open={ocrOpen} onOpenChange={setOcrOpen}>
            <DialogTrigger asChild>
              <Button data-testid={`ocr-fill-page-${page.id}`} variant="outline" className="h-11 gap-2 border-border hover:bg-secondary">
                <ScanLine className="h-4 w-4" /> From Photo
              </Button>
            </DialogTrigger>
            <OcrFillDialog page={page} onDone={() => { setOcrOpen(false); onChange(); }} />
          </Dialog>

          <Dialog open={addOpen} onOpenChange={setAddOpen}>
            <DialogTrigger asChild>
              <Button data-testid={`add-param-page-${page.id}`} className="h-11 gap-2 bg-primary hover:bg-primary/90 text-white">
                <Plus className="h-4 w-4" /> Parameter
              </Button>
            </DialogTrigger>
            <DialogContent className="bg-[#121212] border-border">
              <DialogHeader><DialogTitle>Add parameter</DialogTitle></DialogHeader>
              <div className="grid grid-cols-1 gap-4 py-2">
                <div className="space-y-2">
                  <Label>Name</Label>
                  <Input data-testid="param-name-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Length" className="h-12 bg-secondary border-border" />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label>Value</Label>
                    <Input data-testid="param-value-input" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })}
                      placeholder="200" className="h-12 bg-secondary border-border font-mono" />
                  </div>
                  <div className="space-y-2">
                    <Label>Unit</Label>
                    <Input data-testid="param-unit-input" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })}
                      placeholder="mm" className="h-12 bg-secondary border-border font-mono" />
                  </div>
                </div>
              </div>
              <DialogFooter>
                <Button data-testid="save-param-button" onClick={addParam} disabled={busy}
                  className="bg-primary hover:bg-primary/90 text-white">
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Add"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <AlertDialog>
            <AlertDialogTrigger asChild>
              <button data-testid={`delete-page-${page.id}`}
                className="h-11 w-11 flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-secondary transition-colors">
                <Trash2 className="h-4 w-4" />
              </button>
            </AlertDialogTrigger>
            <AlertDialogContent className="bg-[#121212] border-border">
              <AlertDialogHeader>
                <AlertDialogTitle>Delete page "{page.name}"?</AlertDialogTitle>
                <AlertDialogDescription>All parameters on this page will be removed.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel className="border-border">Cancel</AlertDialogCancel>
                <AlertDialogAction data-testid={`confirm-delete-page-${page.id}`} onClick={() => onDeletePage(page.id)}
                  className="bg-destructive hover:bg-destructive/90 text-white">Delete</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </div>

      {page.parameters.length === 0 ? (
        <div className="p-8 text-center text-sm text-muted-foreground">No parameters. Add manually or scan from a photo.</div>
      ) : (
        <div className="divide-y divide-border" data-testid={`params-list-${page.id}`}>
          <div className="grid grid-cols-12 px-5 py-3 text-[11px] font-mono uppercase tracking-widest text-muted-foreground">
            <div className="col-span-5">Parameter</div>
            <div className="col-span-3">Value</div>
            <div className="col-span-2">Unit</div>
            <div className="col-span-2 text-right" />
          </div>
          {page.parameters.map((p) => {
            const isEditing = editingId === p.id;
            return (
              <div key={p.id} data-testid={`param-row-${p.id}`}
                className="grid grid-cols-12 items-center px-5 py-4 hover:bg-[#161616] transition-colors gap-2">
                {isEditing ? (
                  <>
                    <div className="col-span-5">
                      <Input value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                        className="h-9 bg-secondary border-border text-sm" placeholder="Name" />
                    </div>
                    <div className="col-span-3">
                      <Input value={editForm.value} onChange={(e) => setEditForm({ ...editForm, value: e.target.value })}
                        className="h-9 bg-secondary border-border text-sm font-mono" placeholder="Value" />
                    </div>
                    <div className="col-span-2">
                      <Input value={editForm.unit} onChange={(e) => setEditForm({ ...editForm, unit: e.target.value })}
                        className="h-9 bg-secondary border-border text-sm font-mono" placeholder="Unit" />
                    </div>
                    <div className="col-span-2 flex justify-end gap-1">
                      <Button size="sm" onClick={() => saveEdit(p.id)} className="h-9 bg-primary text-white">Save</Button>
                      <Button size="sm" variant="ghost" onClick={() => setEditingId(null)} className="h-9">Cancel</Button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="col-span-5 font-medium">{p.name}</div>
                    <div className="col-span-3 font-mono text-primary">{p.value}</div>
                    <div className="col-span-2 font-mono text-muted-foreground">{p.unit || "—"}</div>
                    <div className="col-span-2 flex justify-end gap-1">
                      <button data-testid={`edit-param-${p.id}`} onClick={() => startEditing(p)}
                        className="h-9 px-3 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors rounded">
                        Edit
                      </button>
                      <button data-testid={`delete-param-${p.id}`} onClick={() => deleteParam(p.id)}
                        className="h-9 w-9 flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-secondary transition-colors rounded">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function OcrFillDialog({ page, onDone }) {
  const [file, setFile] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [rows, setRows] = useState(null);

  // Arducam Live preview state
  const [isLive, setIsLive] = useState(true);
  const [previewUrl, setPreviewUrl] = useState("");
  const [fallbackPreview, setFallbackPreview] = useState("");

  useEffect(() => {
    let active = true;
    let timer;

    const fetchFrame = async () => {
      if (!active || !isLive) return;
      try {
        const res = await api.get("/preview-arducam", { responseType: "blob" });
        if (!active) return;
        const url = URL.createObjectURL(res.data);
        setPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return url;
        });
      } catch (e) {
        console.error("Frame skipped");
      }
      if (active && isLive) {
        timer = setTimeout(fetchFrame, 500);
      }
    };

    if (isLive) {
      fetchFrame();
    }

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [isLive]);

  const handleFileUpload = (e) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile) {
      setFile(selectedFile);
      setFallbackPreview(URL.createObjectURL(selectedFile));
      setRows(null);
      setIsLive(false);
    }
  };

  const clearUpload = () => {
    setFile(null);
    if (fallbackPreview) URL.revokeObjectURL(fallbackPreview);
    setFallbackPreview("");
    setRows(null);
    setIsLive(true);
  };

  // Funcție de scanare fie prin cadru live / fie prin fișier manual încărcat
  const scan = async () => {
    setScanning(true);
    setRows(null);
    try {
      let imageBlob = file;

      // Dacă nu s-a încărcat un fișier manual, luăm frame-ul curent din preview-ul Arducam
      if (!imageBlob && previewUrl) {
        setIsLive(false);
        const res = await api.get("/preview-arducam", { responseType: "blob" });
        imageBlob = res.data;
      }

      if (!imageBlob) {
        toast.error("No image available to scan");
        setScanning(false);
        setIsLive(true);
        return;
      }

      const fd = new FormData();
      fd.append("file", imageBlob, "arducam_capture.jpg");
      const { data } = await api.post("/ocr/extract", fd, { headers: { "Content-Type": "multipart/form-data" } });
      const parsed = (data.rows && data.rows.length
        ? data.rows.map((r) => ({ ...r, keep: true }))
        : parseOcrRows(data.lines || []));
      setRows(parsed);
      if (parsed.length === 0) toast.info("No text detected. Try a clearer snapshot.");
    } catch (e) {
      toast.error(formatApiErrorDetail(e.response?.data?.detail) || "OCR failed");
      setIsLive(true);
    } finally {
      setScanning(false);
    }
  };

  const saveAll = async () => {
    const keep = (rows || []).filter((r) => r.keep && r.name && r.value);
    if (keep.length === 0) { toast.error("Nothing to save"); return; }
    try {
      for (const r of keep) {
        await api.post(`/pages/${page.id}/parameters`, { name: r.name, value: r.value, unit: r.unit });
      }
      toast.success(`Added ${keep.length} parameter(s)`);
      onDone();
    } catch (e) { toast.error("Failed to save parameters"); }
  };

  return (
    <DialogContent className="bg-[#121212] border-border max-w-2xl max-h-[90vh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2"><Camera className="h-5 w-5 text-primary" /> Capture parameters — {page.name}</DialogTitle>
        <DialogDescription>Vizualizează feed-ul live de la Arducam sau încarcă o poză pentru a extrage parametrii ecranului HMI.</DialogDescription>
      </DialogHeader>

      <div className="space-y-4">
        {/* Panou Live Arducam & Fallback Upload */}
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <div className="text-xs font-mono uppercase tracking-widest text-muted-foreground">Arducam Live Feed</div>
            <button 
              onClick={() => setIsLive(!isLive)} 
              className={`text-[10px] font-mono px-2 py-1 rounded border flex items-center gap-1.5 transition-colors ${isLive ? 'border-[#32D74B]/40 text-[#32D74B] bg-[#32D74B]/10' : 'border-border text-muted-foreground'}`}
            >
              <Radio className={`h-3 w-3 ${isLive ? 'animate-pulse' : ''}`} /> 
              {isLive ? 'FEED ACTIVE' : 'FEED PAUSED'}
            </button>
          </div>

          <div className="aspect-video bg-black rounded border border-border flex items-center justify-center overflow-hidden relative">
            {isLive && previewUrl && !fallbackPreview ? (
              <img src={previewUrl} alt="Live feed" className="w-full h-full object-contain" />
            ) : fallbackPreview ? (
              <div className="relative w-full h-full flex items-center justify-center">
                <img src={fallbackPreview} alt="Uploaded file" className="w-full h-full object-contain bg-black" />
                <button onClick={clearUpload} className="absolute top-2 right-2 bg-black/60 backdrop-blur p-2 rounded text-muted-foreground hover:text-white hover:bg-destructive transition-colors">
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <div className="flex flex-col items-center text-muted-foreground">
                <Loader2 className="h-6 w-6 animate-spin mb-2" /> 
                <span className="font-mono text-xs">Connecting to IMX708...</span>
              </div>
            )}
          </div>

          {!rows && (
            <Button data-testid="run-ocr-button" onClick={scan} disabled={scanning}
              className="w-full h-12 bg-primary hover:bg-primary/90 text-white gap-2 font-bold shadow-lg">
              {scanning ? <><Loader2 className="h-4 w-4 animate-spin" /> Reading parameters…</> : <><ScanLine className="h-5 w-5" /> Capture & Read Parameters</>}
            </Button>
          )}

          <div className="relative py-2">
            <div className="absolute inset-0 flex items-center"><span className="w-full border-t border-border"></span></div>
            <div className="relative flex justify-center text-xs uppercase"><span className="bg-[#121212] px-2 text-muted-foreground">OR UPLOAD MANUALLY</span></div>
          </div>

          {!fallbackPreview && (
            <label className="border-2 border-dashed border-border rounded-lg p-6 flex flex-col items-center justify-center text-center cursor-pointer hover:bg-secondary/50 transition-colors relative group">
              <input type="file" accept="image/*" onChange={handleFileUpload} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
              <UploadCloud className="h-6 w-6 text-muted-foreground mb-2 group-hover:text-primary transition-colors" />
              <div className="text-sm font-medium">Click or drag photo to upload</div>
            </label>
          )}
        </div>

        {rows && (
          <div className="space-y-3 pt-2 border-t border-border">
            <div className="text-xs font-mono uppercase tracking-widest text-muted-foreground">Detected — edit before saving</div>
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1" data-testid="ocr-rows">
              {rows.map((r, i) => (
                <div key={i} className={`grid grid-cols-12 gap-2 items-center border border-border p-2 ${r.keep ? "" : "opacity-40"}`}>
                  <button onClick={() => setRows(rows.map((x, j) => j === i ? { ...x, keep: !x.keep } : x))}
                    className={`col-span-1 h-9 w-9 flex items-center justify-center border ${r.keep ? "bg-primary border-primary" : "border-border"}`}>
                    {r.keep && <Check className="h-4 w-4 text-white" />}
                  </button>
                  <Input value={r.name} onChange={(e) => setRows(rows.map((x, j) => j === i ? { ...x, name: e.target.value } : x))}
                    placeholder="name" className="col-span-5 h-9 bg-secondary border-border text-sm" />
                  <Input value={r.value} onChange={(e) => setRows(rows.map((x, j) => j === i ? { ...x, value: e.target.value } : x))}
                    placeholder="value" className="col-span-3 h-9 bg-secondary border-border text-sm font-mono" />
                  <Input value={r.unit} onChange={(e) => setRows(rows.map((x, j) => j === i ? { ...x, unit: e.target.value } : x))}
                    placeholder="unit" className="col-span-3 h-9 bg-secondary border-border text-sm font-mono" />
                </div>
              ))}
            </div>
            <Button data-testid="save-ocr-params-button" onClick={saveAll}
              className="w-full h-12 bg-primary hover:bg-primary/90 text-white font-bold">Save selected parameters</Button>
          </div>
        )}
      </div>
    </DialogContent>
  );
}
