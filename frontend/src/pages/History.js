import { useEffect, useState } from "react";
import api from "@/lib/api";
import { toast } from "sonner";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { History as HistoryIcon, Loader2, Check, X, User, ImageOff, Trash2, Eye, ShieldCheck } from "lucide-react";

function fmt(iso) {
  try { return new Date(iso).toLocaleString(); } catch { return iso; }
}

export default function History() {
  const { user } = useAuth();
  const [logs, setLogs] = useState(null);
  const [selected, setSelected] = useState(null);

  const load = async () => {
    try {
      const { data } = await api.get("/verifications");
      setLogs(data);
    } catch {
      toast.error("Failed to load history");
      setLogs([]);
    }
  };

  useEffect(() => { load(); }, []);

  const remove = async (id) => {
    try { await api.delete(`/verifications/${id}`); toast.success("Log deleted"); load(); }
    catch { toast.error("Delete failed"); }
  };

  return (
    <div className="space-y-8">
      <div>
        <div className="text-xs font-mono uppercase tracking-widest text-primary mb-2">Audit</div>
        <h1 className="text-4xl sm:text-5xl font-black tracking-tight flex items-center gap-3">
          <HistoryIcon className="h-9 w-9 text-primary" /> Check History
        </h1>
        <p className="text-muted-foreground mt-2">
          Every camera cross-check is logged with the operator and a timestamp.
          {user?.role === "admin" ? " You see all operators' checks." : " You see your own checks."}
          {" "}Photos are kept 30 days; the text record is kept 3 months.
        </p>
      </div>

      {logs === null ? (
        <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
      ) : logs.length === 0 ? (
        <div className="border border-dashed border-border p-16 text-center" data-testid="history-empty">
          <HistoryIcon className="h-12 w-12 mx-auto text-muted-foreground/40 mb-4" />
          <p className="text-muted-foreground">No cross-checks logged yet. Run a Verify to create an audit entry.</p>
        </div>
      ) : (
        <div className="border border-border divide-y divide-border" data-testid="history-list">
          {logs.map((log) => (
            <div key={log.id} data-testid={`history-row-${log.id}`}
              className="flex items-center gap-4 p-5 bg-[#121212] hover:bg-[#161616] transition-colors">
              <div className={`h-12 w-12 shrink-0 flex items-center justify-center font-mono text-xs font-bold ${
                log.all_pass ? "bg-[#32D74B] text-black" : "bg-destructive text-white"
              }`}>
                {log.passed}/{log.total}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold truncate">{log.machine_name} · {log.recipe_name}</span>
                  <Badge variant="outline" className="border-border text-muted-foreground font-mono text-[10px]">
                    {log.page_name}
                  </Badge>
                  {log.all_pass
                    ? <Badge className="bg-[#32D74B]/15 text-[#32D74B] border border-[#32D74B]/40">PASS</Badge>
                    : <Badge className="bg-destructive/15 text-destructive border border-destructive/40">FAIL</Badge>}
                </div>
                <div className="flex items-center gap-3 text-xs text-muted-foreground font-mono mt-1">
                  <span className="flex items-center gap-1"><User className="h-3 w-3" /> {log.user_name || log.user_email}</span>
                  <span>{fmt(log.created_at)}</span>
                </div>
              </div>
              <Button data-testid={`view-log-${log.id}`} variant="outline" size="sm"
                onClick={() => setSelected(log)} className="h-10 gap-2 border-border hover:bg-secondary">
                <Eye className="h-4 w-4" /> View
              </Button>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <button data-testid={`delete-log-${log.id}`}
                    className="h-10 w-10 flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-secondary transition-colors">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </AlertDialogTrigger>
                <AlertDialogContent className="bg-[#121212] border-border">
                  <AlertDialogHeader>
                    <AlertDialogTitle>Delete this log?</AlertDialogTitle>
                    <AlertDialogDescription>This audit entry will be permanently removed.</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel className="border-border">Cancel</AlertDialogCancel>
                    <AlertDialogAction data-testid={`confirm-delete-log-${log.id}`} onClick={() => remove(log.id)}
                      className="bg-destructive hover:bg-destructive/90 text-white">Delete</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          ))}
        </div>
      )}

      <Dialog open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
        <DialogContent className="bg-[#121212] border-border max-w-3xl max-h-[90vh] overflow-y-auto" data-testid="log-detail-dialog">
          {selected && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-primary" />
                  {selected.machine_name} · {selected.recipe_name} · {selected.page_name}
                </DialogTitle>
              </DialogHeader>
              <div className="grid md:grid-cols-2 gap-5">
                <div className="space-y-2">
                  <div className="text-xs font-mono uppercase tracking-widest text-muted-foreground">Captured photo</div>
                  {selected.photo_data ? (
                    <img src={selected.photo_data} alt="captured" className="w-full border border-border" data-testid="log-photo" />
                  ) : (
                    <div className="border border-dashed border-border p-10 text-center text-sm text-muted-foreground flex flex-col items-center gap-2">
                      <ImageOff className="h-8 w-8 opacity-40" /> Photo expired (kept 30 days). Text record retained.
                    </div>
                  )}
                  <div className="text-xs font-mono text-muted-foreground">
                    By {selected.user_name || selected.user_email} · {fmt(selected.created_at)}
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="text-xs font-mono uppercase tracking-widest text-muted-foreground">
                    Results — {selected.passed}/{selected.total} pass
                  </div>
                  {selected.results.map((r) => (
                    <div key={r.parameter_id}
                      className={`flex items-center justify-between gap-2 border p-3 ${
                        r.status === "pass" ? "border-[#32D74B]/40 bg-[#32D74B]/5" : "border-destructive/40 bg-destructive/5"
                      }`}>
                      <div className="min-w-0">
                        <div className="font-medium truncate">{r.name}</div>
                        <div className="font-mono text-xs text-muted-foreground">expected {r.expected}</div>
                      </div>
                      <div className={`h-8 w-8 shrink-0 flex items-center justify-center ${
                        r.status === "pass" ? "bg-[#32D74B] text-black" : "bg-destructive text-white"
                      }`}>
                        {r.status === "pass" ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
