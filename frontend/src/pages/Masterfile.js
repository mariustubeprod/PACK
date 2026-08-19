import { useState, useEffect, useCallback } from "react";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { Loader2, ScanLine, Download, Trash2, Plus, Gauge } from "lucide-react";

const empty = {
  equipment_id: "",
  equipment_name: "",
  uptime: "",
  downtime: "",
  failures: 0,
  mtbf: "",
  mttr: "",
  efficiency: "",
  bags: "",
  cases: "",
};

export default function Masterfile() {
  const [form, setForm] = useState(empty);
  const [readings, setReadings] = useState([]);
  const [timestamps, setTimestamps] = useState([]);
  const [loading, setLoading] = useState(false);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get("/equipment/readings");
      setReadings(data);
    } catch {
      toast.error("Could not load readings");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setOcrLoading(true);
    setTimestamps([]);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("equipment_name", form.equipment_name);
      fd.append("equipment_id", form.equipment_id);
      const { data } = await api.post("/equipment/analyze", fd, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      setTimestamps(data.timestamps || []);
      setForm((f) => ({
        ...f,
        uptime: data.uptime || f.uptime,
        downtime: data.downtime || f.downtime,
        failures: data.failures ?? f.failures,
        mtbf: data.mtbf || f.mtbf,
        mttr: data.mttr || f.mttr,
        efficiency: data.efficiency ?? f.efficiency,
        bags: data.bags ?? f.bags,
        cases: data.cases ?? f.cases,
      }));
      toast.success(`HMI read — status ${data.metrics?.status || "?"}. Review & save.`);
    } catch {
      toast.error("Could not read the HMI screen");
    } finally {
      setOcrLoading(false);
      e.target.value = "";
    }
  };

  const save = async () => {
    if (!form.equipment_id.trim()) {
      toast.error("Equipment ID is required");
      return;
    }
    setSaving(true);
    try {
      const { data } = await api.post("/equipment/readings", {
        equipment_id: form.equipment_id.trim(),
        equipment_name: form.equipment_name.trim(),
        uptime: form.uptime || "00:00:00",
        downtime: form.downtime || "00:00:00",
        failures: Number(form.failures) || 0,
        mtbf: form.mtbf || "",
        mttr: form.mttr || "",
        efficiency: form.efficiency === "" ? null : Number(form.efficiency),
        bags: form.bags === "" ? null : Number(form.bags),
        cases: form.cases === "" ? null : Number(form.cases),
      });
      toast.success(`Saved — status ${data.status}`);
      setForm(empty);
      setTimestamps([]);
      load();
    } catch {
      toast.error("Could not save reading");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id) => {
    try {
      await api.delete(`/equipment/readings/${id}`);
      load();
    } catch {
      toast.error("Delete failed");
    }
  };

  const download = async () => {
    try {
      const res = await api.get("/equipment/masterfile", { responseType: "blob" });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const a = document.createElement("a");
      a.href = url;
      a.download = `masterfile_${Date.now()}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      toast.success("Masterfile downloaded");
    } catch {
      toast.error("Export failed");
    }
  };

  const field = (key, label, props = {}) => (
    <div className="space-y-1.5">
      <Label className="text-xs uppercase tracking-widest text-muted-foreground font-mono">{label}</Label>
      <Input
        data-testid={`field-${key}`}
        value={form[key]}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
        className="bg-secondary/50 border-border"
        {...props}
      />
    </div>
  );

  return (
    <div className="space-y-8" data-testid="masterfile-page">
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight flex items-center gap-3">
            <Gauge className="h-7 w-7 text-primary" /> Equipment Masterfile
          </h1>
          <p className="text-sm text-muted-foreground mt-1 font-mono">
            OCR running times · MTBF / MTTR / Efficiency · structured Excel export
          </p>
        </div>
        <Button data-testid="download-masterfile-btn" onClick={download} className="gap-2">
          <Download className="h-4 w-4" /> Export Masterfile
        </Button>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Reading form */}
        <div className="border border-border bg-[#0A0A0A] p-6 space-y-5">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Plus className="h-4 w-4 text-primary" /> New reading
          </h2>

          <div className="border border-dashed border-primary/40 p-4 space-y-3 bg-primary/5">
            <Label className="text-xs uppercase tracking-widest text-primary font-mono">
              1 · Read the whole HMI screen from a photo
            </Label>
            <p className="text-[11px] text-muted-foreground -mt-1">
              Type the equipment name/ID below, then upload the HMI photo — uptime, downtime,
              failures and consumables are filled automatically.
            </p>
            <input
              data-testid="ocr-file-input"
              type="file"
              accept="image/*"
              onChange={onFile}
              className="block w-full text-sm text-muted-foreground file:mr-4 file:py-2 file:px-4 file:border file:border-border file:bg-secondary file:text-foreground file:text-sm"
            />
            {ocrLoading && (
              <div className="flex items-center gap-2 text-sm text-primary">
                <Loader2 className="h-4 w-4 animate-spin" /> Reading HMI screen…
              </div>
            )}
            {timestamps.length > 0 && (
              <div className="flex flex-wrap gap-2" data-testid="ocr-timestamps">
                {timestamps.map((t, i) => (
                  <button
                    key={i}
                    onClick={() => setForm((f) => ({ ...f, uptime: t.time }))}
                    className="text-xs font-mono px-2 py-1 border border-primary/40 bg-primary/10 text-primary hover:bg-primary/20"
                    title={`raw: ${t.raw}`}
                  >
                    <ScanLine className="h-3 w-3 inline mr-1" />
                    {t.time}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            {field("equipment_id", "Equipment ID *")}
            {field("equipment_name", "Equipment name")}
            {field("uptime", "Uptime / Running (HH:MM:SS)")}
            {field("downtime", "Downtime (HH:MM:SS)")}
            {field("mtbf", "MTBF (HH:MM:SS)")}
            {field("mttr", "MTTR (HH:MM:SS)")}
            {field("efficiency", "Efficiency (%)", { type: "number", step: "0.1" })}
            {field("failures", "Nr. events / failures", { type: "number", min: 0 })}
            {field("bags", "Bags (count)", { type: "number", min: 0 })}
            {field("cases", "Cases (count)", { type: "number", min: 0 })}
          </div>

          <Button data-testid="save-reading-btn" onClick={save} disabled={saving} className="w-full gap-2">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            Save reading & compute metrics
          </Button>
        </div>

        {/* Readings list */}
        <div className="border border-border bg-[#0A0A0A] p-6 space-y-4">
          <h2 className="text-lg font-semibold">Readings ({readings.length})</h2>
          {loading ? (
            <div className="flex items-center gap-2 text-muted-foreground text-sm">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading…
            </div>
          ) : readings.length === 0 ? (
            <p className="text-sm text-muted-foreground">No readings yet.</p>
          ) : (
            <div className="space-y-3 max-h-[520px] overflow-auto pr-1" data-testid="readings-list">
              {readings.map((r) => (
                <div key={r.id} className="border border-border p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="font-semibold">
                      {r.equipment_name}{" "}
                      <span className="text-xs font-mono text-muted-foreground">#{r.equipment_id}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge
                        data-testid={`status-${r.equipment_id}`}
                        className={r.status === "OK" ? "bg-green-600" : "bg-red-600"}
                      >
                        {r.status}
                      </Badge>
                      <button onClick={() => remove(r.id)} className="text-muted-foreground hover:text-red-500">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-xs font-mono">
                    <Metric label="Uptime" value={r.metrics?.uptime} />
                    <Metric label="Downtime" value={r.metrics?.downtime} />
                    <Metric label="Failures" value={r.metrics?.failures} />
                    <Metric label="MTBF" value={r.metrics?.mtbf} />
                    <Metric label="MTTR" value={r.metrics?.mttr} />
                    <Metric label="Efficiency" value={`${r.metrics?.efficiency}%`} />
                  </div>
                  {(r.bags != null || r.cases != null) && (
                    <div className="flex gap-2 flex-wrap pt-1">
                      {r.bags != null && (
                        <span className="text-[11px] px-2 py-0.5 border border-border text-muted-foreground">
                          Bags: {r.bags}
                        </span>
                      )}
                      {r.cases != null && (
                        <span className="text-[11px] px-2 py-0.5 border border-border text-muted-foreground">
                          Cases: {r.cases}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Metric({ label, value }) {
  return (
    <div className="border border-border/60 px-2 py-1">
      <div className="text-[10px] uppercase tracking-widest text-muted-foreground">{label}</div>
      <div className="text-foreground">{value ?? "—"}</div>
    </div>
  );
}
