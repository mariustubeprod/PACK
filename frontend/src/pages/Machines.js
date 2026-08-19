import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import api, { formatApiErrorDetail } from "@/lib/api";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Plus, Trash2, Cpu, ChevronRight, Loader2, ArrowUp, ArrowDown } from "lucide-react";

export default function Machines() {
  const navigate = useNavigate();
  const [machines, setMachines] = useState(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", description: "" });
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const { data } = await api.get("/machines");
      setMachines(data);
    } catch (e) {
      toast.error("Failed to load machines");
      setMachines([]);
    }
  };

  useEffect(() => { load(); }, []);

  const create = async () => {
    if (!form.name.trim()) return;
    setBusy(true);
    try {
      // Atribuie automat un ordin nou la creare (la sfârșitul listei)
      const currentList = machines || [];
      const newOrder = currentList.length > 0 ? Math.max(...currentList.map(m => m.order || 0)) + 1 : 0;
      
      await api.post("/machines", { ...form, order: newOrder });
      toast.success("Machine created");
      setForm({ name: "", description: "" });
      setOpen(false);
      load();
    } catch (e) {
      toast.error(formatApiErrorDetail(e.response?.data?.detail));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id) => {
    try {
      await api.delete(`/machines/${id}`);
      toast.success("Machine deleted");
      load();
    } catch (e) {
      toast.error("Delete failed");
    }
  };

  // Funcție pentru reordonare manuală (Sus / Jos)
  const moveMachine = async (index, direction) => {
    const sorted = [...sortedMachines];
    const targetIndex = direction === 'up' ? index - 1 : index + 1;

    if (targetIndex < 0 || targetIndex >= sorted.length) return;

    const item1 = sorted[index];
    const item2 = sorted[targetIndex];

    // Schimbă valorile de 'order' între ele
    const order1 = item2.order ?? targetIndex;
    const order2 = item1.order ?? index;

    try {
      await api.patch(`/machines/${item1.id}/order`, { order: order1 });
      await api.patch(`/machines/${item2.id}/order`, { order: order2 });
      load();
    } catch (e) {
      toast.error("Failed to update order");
    }
  };

  // Sortează mașinile după proprietatea 'order'
  const sortedMachines = machines ? [...machines].sort((a, b) => (a.order || 0) - (b.order || 0)) : [];
  
  const [showScroll, setShowScroll] = useState(false);

  useEffect(() => {
    const checkScroll = () => {
      setShowScroll(window.scrollY > 0);
    };
    window.addEventListener("scroll", checkScroll);
    return () => window.removeEventListener("scroll", checkScroll);
  }, []);

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="space-y-8">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <div className="text-xs font-mono uppercase tracking-widest text-primary mb-2">Overview</div>
          <h1 className="text-4xl sm:text-5xl font-black tracking-tight">Machines</h1>
          <p className="text-muted-foreground mt-2">Each machine keeps its own isolated recipes and parameters.</p>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button data-testid="add-machine-button" className="h-14 px-6 bg-primary hover:bg-primary/90 text-white gap-2">
              <Plus className="h-5 w-5" /> New Machine
            </Button>
          </DialogTrigger>
          <DialogContent className="bg-[#121212] border-border">
            <DialogHeader><DialogTitle>Create machine</DialogTitle></DialogHeader>
            <div className="space-y-4 py-2">
              <div className="space-y-2">
                <Label>Name</Label>
                <Input data-testid="machine-name-input" value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="CNC Lathe #3" className="h-12 bg-secondary border-border" />
              </div>
              <div className="space-y-2">
                <Label>Description</Label>
                <Textarea data-testid="machine-description-input" value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Optional notes" className="bg-secondary border-border" />
              </div>
            </div>
            <DialogFooter>
              <Button data-testid="save-machine-button" onClick={create} disabled={busy}
                className="bg-primary hover:bg-primary/90 text-white">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Create"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {machines === null ? (
        <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
      ) : sortedMachines.length === 0 ? (
        <div className="border border-dashed border-border p-16 text-center" data-testid="machines-empty">
          <Cpu className="h-12 w-12 mx-auto text-muted-foreground/40 mb-4" />
          <p className="text-muted-foreground">No machines yet. Create your first machine to begin.</p>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-px bg-border border border-border" data-testid="machines-grid">
          {sortedMachines.map((m, index) => (
            <div key={m.id} data-testid={`machine-card-${m.id}`}
              className="bg-[#121212] p-6 flex flex-col justify-between min-h-[180px] group hover:bg-[#161616] transition-colors relative">
              
              <div className="flex items-start justify-between">
                <div className="h-11 w-11 flex items-center justify-center bg-secondary border border-border">
                  <Cpu className="h-5 w-5 text-primary" />
                </div>
                
                {/* Săgețile și coșul de gunoi grupate în același flex container */}
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1 bg-secondary/80 border border-border rounded p-0.5">
                    <button
                      title="Move Up"
                      onClick={(e) => { e.stopPropagation(); moveMachine(index, 'up'); }}
                      disabled={index === 0}
                      className="h-7 w-7 flex items-center justify-center text-muted-foreground hover:text-white disabled:opacity-30 transition-colors rounded-sm"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      title="Move Down"
                      onClick={(e) => { e.stopPropagation(); moveMachine(index, 'down'); }}
                      disabled={index === sortedMachines.length - 1}
                      className="h-7 w-7 flex items-center justify-center text-muted-foreground hover:text-white disabled:opacity-30 transition-colors rounded-sm"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <button data-testid={`delete-machine-${m.id}`}
                        className="h-9 w-9 flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-secondary rounded transition-colors">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </AlertDialogTrigger>
                    <AlertDialogContent className="bg-[#121212] border-border">
                      <AlertDialogHeader>
                        <AlertDialogTitle>Delete "{m.name}"?</AlertDialogTitle>
                        <AlertDialogDescription>
                          This permanently deletes the machine and all its recipes, pages and parameters.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel className="border-border">Cancel</AlertDialogCancel>
                        <AlertDialogAction data-testid={`confirm-delete-machine-${m.id}`}
                          onClick={() => remove(m.id)}
                          className="bg-destructive hover:bg-destructive/90 text-white">Delete</AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </div>

              <button onClick={() => navigate(`/machines/${m.id}`)} className="text-left mt-4">
                <h3 className="text-xl font-bold tracking-tight">{m.name}</h3>
                {m.description && <p className="text-sm text-muted-foreground line-clamp-2 mt-1">{m.description}</p>}
                <div className="flex items-center justify-between mt-4 pt-4 border-t border-border">
                  <span className="text-xs font-mono uppercase tracking-widest text-muted-foreground">
                    {m.recipe_count} recipe{m.recipe_count === 1 ? "" : "s"}
                  </span>
                  <ChevronRight className="h-4 w-4 text-primary group-hover:translate-x-1 transition-transform" />
                </div>
              </button>
            </div>
          ))}
        </div>
      )}
      
      {/* Butonul de Scroll to Top (Forțat să fie vizibil) */}
      <button
        onClick={scrollToTop}
        className="fixed bottom-8 right-8 z-[9999] p-4 bg-primary hover:bg-primary/90 text-white rounded-full shadow-2xl transition-all flex items-center justify-center cursor-pointer"
        style={{ position: 'fixed', bottom: '30px', right: '30px', zIndex: 9999 }}
        aria-label="Scroll to top"
      >
        <ArrowUp className="h-6 w-6" />
      </button>
    </div>
  );
}
