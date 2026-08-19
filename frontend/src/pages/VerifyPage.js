import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import api, { formatApiErrorDetail } from "@/lib/api";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ChevronLeft, ShieldCheck, Loader2, Check, X, HelpCircle, ScanLine, Camera, Radio, UploadCloud } from "lucide-react";

export default function VerifyPage() {
  const { recipeId, pageId } = useParams();
  const navigate = useNavigate();
  const [page, setPage] = useState(null);
  const [file, setFile] = useState(null);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);

  const [isLive, setIsLive] = useState(true);
  const [previewUrl, setPreviewUrl] = useState("");
  const [fallbackPreview, setFallbackPreview] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get(`/recipes/${recipeId}/pages`);
        const found = data.find((p) => p.id === pageId);
        if (!found) { toast.error("Page not found"); navigate(`/recipes/${recipeId}`); return; }
        setPage(found);
      } catch { navigate(`/recipes/${recipeId}`); }
    })();
    /* eslint-disable-next-line */
  }, [recipeId, pageId]);

  useEffect(() => {
    let active = true;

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
        requestAnimationFrame(fetchFrame);
      }
    };

    if (isLive) {
      fetchFrame();
    }

    return () => {
      active = false;
    };
  }, [isLive]);

  const runArducamVerify = async () => {
    setIsLive(false);
    setRunning(true);
    setResult(null);
    try {
      const { data } = await api.post(`/pages/${pageId}/verify-arducam`);
      
      if (data.early_fail) {
        data.error_messages.forEach(msg => toast.error(msg, { duration: 6000 }));
        return; 
      }

      setResult(data);
      if (data.all_pass) toast.success("Perfect! All parameters matched.");
      else toast.warning(`${data.total - data.passed} mismatch(es) found.`);
    } catch (e) {
      toast.error(formatApiErrorDetail(e.response?.data?.detail) || "Arducam verification failed");
    } finally { 
      setRunning(false);
      setIsLive(true);
    }
  };

  const handleFileUpload = (e) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile) {
      setFile(selectedFile);
      setFallbackPreview(URL.createObjectURL(selectedFile));
      setResult(null);
      setIsLive(false);
    }
  };

  const clearUpload = () => {
    setFile(null);
    if (fallbackPreview) URL.revokeObjectURL(fallbackPreview);
    setFallbackPreview("");
    setResult(null);
    setIsLive(true);
  };

  const runVerify = async () => {
    if (!file) { toast.error("Please upload a photo first"); return; }
    setRunning(true);
    setResult(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const { data } = await api.post(`/pages/${pageId}/verify-photo`, fd, {
        headers: { "Content-Type": "multipart/form-data" },
      });

      if (data.match === false) {
        setResult(data);
        toast.error(data.message, { duration: 8000 });
        return;
      }

      setResult(data);
      if (data.all_pass) toast.success("All parameters matched");
      else toast.error(`${data.total - data.passed} mismatch(es) found`);
    } catch (e) {
      toast.error(formatApiErrorDetail(e.response?.data?.detail) || "Verification failed");
    } finally { setRunning(false); }
  };

  if (!page) return <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;

  return (
    <div className="space-y-8">
      <button data-testid="back-to-recipe" onClick={() => navigate(`/recipes/${recipeId}`)}
        className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors">
        <ChevronLeft className="h-4 w-4" /> Back to recipe
      </button>

      <div>
        <div className="text-xs font-mono uppercase tracking-widest text-primary mb-2">Cross-check</div>
        <h1 className="text-4xl font-black tracking-tight flex items-center gap-3">
          <ShieldCheck className="h-8 w-8 text-primary" /> Verify — {page.name}
        </h1>
        <p className="text-muted-foreground mt-2">
          Aliniază ecranul HMI astfel încât Rețeta și Calea Meniului să cadă exact în chenarele de ghidaj.
        </p>
      </div>

      <div className="grid lg:grid-cols-2 gap-px bg-border border border-border">
        {/* Left: capture */}
        <div className="bg-[#121212] p-6 space-y-6">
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
            {isLive && previewUrl ? (
              <img src={previewUrl} alt="Live feed" className="w-full h-full object-contain" />
            ) : isLive && !previewUrl ? (
              <div className="flex flex-col items-center text-muted-foreground">
                <Loader2 className="h-6 w-6 animate-spin mb-2" /> 
                <span className="font-mono text-xs">Connecting to IMX708...</span>
              </div>
            ) : (
              <div className="flex flex-col items-center text-primary">
                <Camera className="h-8 w-8 mb-3 animate-pulse" /> 
                <span className="font-mono text-sm tracking-widest">CAPTURING HD FRAME</span>
              </div>
            )}

            {/* OVERLAY: Chenare repoziționate */}
            {isLive && previewUrl && (
              <div className="absolute inset-0 pointer-events-none overflow-hidden">
                
                {/* 1. CHENAR RECIPE (Mutat spre dreapta) */}
                <div className="absolute top-[9%] left-[25%] w-[50%] h-[10%] border-2 border-primary bg-primary/10">
                  <div className="absolute -top-4 left-0 text-[9px] font-mono text-primary font-bold tracking-widest bg-black px-1 rounded">
                    RECIPE AREA
                  </div>
                </div>

                {/* 2. CHENAR MENU PATH */}
                <div className="absolute top-[19.5%] left-[10%] w-[65%] h-[9%] border-2 border-amber-400 bg-amber-400/10">
                  <div className="absolute -top-4 left-0 text-[9px] font-mono text-amber-400 font-bold tracking-widest bg-black px-1 rounded">
                    MENU PATH AREA
                  </div>
                </div>

              </div>
            )}
          </div>

          <Button data-testid="run-arducam-button" onClick={runArducamVerify} disabled={running}
            className="w-full h-16 bg-primary hover:bg-primary/90 text-white gap-3 text-lg font-bold shadow-lg">
            {running ? <><Loader2 className="h-6 w-6 animate-spin" /> Verifying OCR…</> : <><ScanLine className="h-6 w-6" /> Live Arducam Verify</>}
          </Button>

          <div className="relative py-4">
            <div className="absolute inset-0 flex items-center"><span className="w-full border-t border-border"></span></div>
            <div className="relative flex justify-center text-xs uppercase"><span className="bg-[#121212] px-2 text-muted-foreground">OR UPLOAD MANUALLY</span></div>
          </div>

          <div className="space-y-4 opacity-70 hover:opacity-100 transition-opacity">
            {!fallbackPreview ? (
              <label className="border-2 border-dashed border-border rounded-lg p-8 flex flex-col items-center justify-center text-center cursor-pointer hover:bg-secondary/50 transition-colors relative group">
                <input type="file" accept="image/*" onChange={handleFileUpload} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
                <UploadCloud className="h-8 w-8 text-muted-foreground mb-3 group-hover:text-primary transition-colors" />
                <div className="text-sm font-medium">Click or drag photo to upload</div>
                <div className="text-xs text-muted-foreground mt-1">JPEG, PNG only</div>
              </label>
            ) : (
              <div className="relative rounded-lg overflow-hidden border border-border">
                <img src={fallbackPreview} alt="Uploaded file" className="w-full h-auto max-h-[300px] object-contain bg-black" />
                <button onClick={clearUpload} className="absolute top-2 right-2 bg-black/60 backdrop-blur p-2 rounded text-muted-foreground hover:text-white hover:bg-destructive transition-colors">
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            <Button data-testid="run-verify-button" onClick={runVerify} disabled={running || !file}
              className="w-full h-12 bg-secondary hover:bg-secondary/80 text-foreground gap-2">
              {running ? <><Loader2 className="h-4 w-4 animate-spin" /> Verifying…</> : <><ScanLine className="h-4 w-4" /> Run with uploaded photo</>}
            </Button>
          </div>
        </div>

        {/* Right: results */}
        <div className="bg-[#121212] p-6 space-y-5">
          <div className="flex items-center justify-between">
            <div className="text-xs font-mono uppercase tracking-widest text-muted-foreground">Match results</div>
            {result && (
              <span data-testid="verify-summary"
                className={`font-mono text-sm px-3 py-1 border ${result.all_pass ? "text-[#32D74B] border-[#32D74B]/40 bg-[#32D74B]/10" : "text-destructive border-destructive/40 bg-destructive/10"}`}>
                {result.passed}/{result.total} PASS
              </span>
            )}
          </div>

          {!result ? (
            <div className="border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
              Run a cross-check to see matches for {page.parameters.length} stored parameter(s).
            </div>
          ) : result.match === false ? (
            <div data-testid="wrong-page-warning" className="border border-amber-400/50 bg-amber-400/10 p-6 space-y-3">
              <div className="text-amber-400 font-bold uppercase tracking-widest text-xs">
                {result.reason === "recipe" ? "Wrong recipe loaded" : "Wrong page on equipment"}
              </div>
              <p className="text-sm text-foreground">{result.message}</p>
              {result.reason === "recipe" ? (
                <div className="font-mono text-xs text-muted-foreground">
                  detected recipe: <span className="text-amber-400">{result.detected_recipe || "—"}</span>
                  {"  ·  "}expected: <span className="text-foreground">{result.expected_recipe}</span>
                </div>
              ) : (
                <div className="font-mono text-xs text-muted-foreground">
                  detected page: <span className="text-amber-400">{result.detected_page || "—"}</span>
                  {"  ·  "}expected: <span className="text-foreground">{result.expected_page}</span>
                </div>
              )}
              {result.path?.length > 0 && (
                <div className="font-mono text-[11px] text-muted-foreground">path: {result.path.join(" › ")}</div>
              )}
            </div>
          ) : result.total === 0 ? (
            <div className="border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
              This page has no parameters to verify.
            </div>
          ) : (
            <div className="space-y-2" data-testid="verify-results">
              {result.results.map((r) => (
                <div key={r.parameter_id} data-testid={`verify-row-${r.parameter_id}`}
                  className={`flex items-center justify-between gap-3 border p-4 ${
                    r.status === "pass" ? "border-[#32D74B]/40 bg-[#32D74B]/5" : "border-destructive/40 bg-destructive/5"
                  }`}>
                  <div className="min-w-0">
                    <div className="font-medium truncate">{r.name}</div>
                    <div className="font-mono text-sm text-muted-foreground">
                      expected <span className="text-foreground">{r.expected}</span>
                    </div>
                    {r.status === "pass" ? (
                      <div className="font-mono text-xs text-[#32D74B] mt-1 truncate">read: {r.matched_text}</div>
                    ) : (
                      <div className="font-mono text-xs text-destructive mt-1">
                        {r.value_found ? "unit not found in reading" : "value not found in reading"}
                      </div>
                    )}
                  </div>
                  <div className={`h-10 w-10 shrink-0 flex items-center justify-center ${
                    r.status === "pass" ? "bg-[#32D74B] text-black" : "bg-destructive text-white"
                  }`}>
                    {r.status === "pass" ? <Check className="h-5 w-5" /> : <X className="h-5 w-5" />}
                  </div>
                </div>
              ))}

              {result.ocr_lines?.length > 0 && (
                <details className="mt-4 border border-border">
                  <summary className="cursor-pointer px-4 py-3 text-xs font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-2">
                    <HelpCircle className="h-4 w-4" /> Raw OCR reading ({result.ocr_lines.length} lines)
                  </summary>
                  <div className="px-4 py-3 border-t border-border font-mono text-xs text-muted-foreground space-y-1" data-testid="raw-ocr">
                    {result.ocr_lines.map((l, i) => <div key={i}>{l}</div>)}
                  </div>
                </details>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
