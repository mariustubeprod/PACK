import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import api, { formatApiErrorDetail } from "@/lib/api";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Plus, Trash2, ChevronLeft, ChevronRight, FileStack, Loader2, Cpu, ArrowUp, ArrowDown } from "lucide-react";

export default function MachineDetail() {
  const { machineId } = useParams();
  const navigate = useNavigate();
  const [machine, setMachine] = useState(null);
  const [recipes, setRecipes] = useState(null);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [showScroll, setShowScroll] = useState(false);

  const load = async () => {
    try {
      const [m, r] = await Promise.all([
        api.get(`/machines/${machineId}`),
        api.get(`/machines/${machineId}/recipes`),
      ]);
      setMachine(m.data);
      setRecipes(r.data);
    } catch (e) {
      toast.error("Failed to load machine");
      navigate("/");
    }
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [machineId]);

  // Monitorizează scroll-ul pentru butonul de "Scroll to Top"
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

  const create = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      const currentList = recipes || [];
      const newOrder = currentList.length > 0 ? Math.max(...currentList.map(r => r.order || 0)) + 1 : 0;

      await api.post(`/machines/${machineId}/recipes`, { name, order: newOrder });
      toast.success("Recipe created");
      setName(""); setOpen(false); load();
    } catch (e) {
      toast.error(formatApiErrorDetail(e.response?.data?.detail));
    } finally { setBusy(false); }
  };

  const remove = async (id) => {
    try { await api.delete(`/recipes/${id}`); toast.success("Recipe deleted"); load(); }
    catch { toast.error("Delete failed"); }
  };

  // Funcție pentru reordonare manuală rețete (Sus / Jos)
  const moveRecipe = async (index, direction) => {
    const sorted = [...sortedRecipes];
    const targetIndex = direction === 'up' ? index - 1 : index + 1;

    if (targetIndex < 0 || targetIndex >= sorted.length) return;

    const item1 = sorted[index];
    const item2 = sorted[targetIndex];

    const order1 = item2.order ?? targetIndex;
    const order2 = item1.order ?? index;

    try {
      await api.patch(`/recipes/${item1.id}/order`, { order: order1 });
      await api.patch(`/recipes/${item2.id}/order`, { order: order2 });
      load();
    } catch (e) {
      toast.error("Failed to update recipe order");
    }
  };

  // Sortează rețetele după proprietatea 'order'
  const sortedRecipes = recipes ? [...recipes].sort((a, b) => (a.order || 0) - (b.order || 0)) : [];

  if (!machine || recipes === null)
    return <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;

  return (
    <div className="space-y-8">
      <button data-testid="back-to-machines" onClick={() => navigate("/")}
        className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors">
        <ChevronLeft className="h-4 w-4" /> All machines
      </button>

      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div className="flex items-start gap-4">
          <div className="h-14 w-14 flex items-center justify-center bg-secondary border border-border">
            <Cpu className="h-7 w-7 text-primary" />
          </div>
          <div>
            <h1 className="text-4xl font-black tracking-tight" data-testid="machine-title">{machine.name}</h1>
            {machine.description && <p className="text-muted-foreground mt-1 max-w-2xl">{machine.description}</p>}
          </div>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button data-testid="add-recipe-button" className="h-14 px-6 bg-primary hover:bg-primary/90 text-white gap-2">
              <Plus className="h-5 w-5" /> New Recipe
            </Button>
          </DialogTrigger>
          <DialogContent className="bg-[#121212] border-border">
            <DialogHeader><DialogTitle>Create recipe</DialogTitle></DialogHeader>
            <div className="space-y-2 py-2">
              <Label>Recipe name</Label>
              <Input data-testid="recipe-name-input" value={name} onChange={(e) => setName(e.target.value)}
                placeholder="Product A — Batch spec" className="h-12 bg-secondary border-border" />
            </div>
            <DialogFooter>
              <Button data-testid="save-recipe-button" onClick={create} disabled={busy}
                className="bg-primary hover:bg-primary/90 text-white">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Create"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <div>
        <div className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">Recipes</div>
        {sortedRecipes.length === 0 ? (
          <div className="border border-dashed border-border p-16 text-center" data-testid="recipes-empty">
            <FileStack className="h-12 w-12 mx-auto text-muted-foreground/40 mb-4" />
            <p className="text-muted-foreground">No recipes yet for this machine.</p>
          </div>
        ) : (
          <div className="border border-border divide-y divide-border" data-testid="recipes-list">
            {sortedRecipes.map((r, index) => (
              <div key={r.id} data-testid={`recipe-row-${r.id}`}
                className="flex items-center justify-between bg-[#121212] hover:bg-[#161616] transition-colors">
                
                <button onClick={() => navigate(`/recipes/${r.id}`)} className="flex-1 flex items-center gap-4 p-6 text-left">
                  <FileStack className="h-5 w-5 text-primary shrink-0" />
                  <div>
                    <div className="font-semibold">{r.name}</div>
                    <div className="text-xs font-mono uppercase tracking-widest text-muted-foreground mt-1">
                      {r.page_count} page{r.page_count === 1 ? "" : "s"}
                    </div>
                  </div>
                </button>

                <div className="flex items-center gap-2 pr-4">
                  {/* Butoanele de Reordonare (Sus / Jos) */}
                  <div className="flex items-center gap-1 bg-secondary/80 border border-border rounded p-0.5">
                    <button
                      title="Move Up"
                      onClick={() => moveRecipe(index, 'up')}
                      disabled={index === 0}
                      className="h-7 w-7 flex items-center justify-center text-muted-foreground hover:text-white disabled:opacity-30 transition-colors"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      title="Move Down"
                      onClick={() => moveRecipe(index, 'down')}
                      disabled={index === sortedRecipes.length - 1}
                      className="h-7 w-7 flex items-center justify-center text-muted-foreground hover:text-white disabled:opacity-30 transition-colors"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <button data-testid={`delete-recipe-${r.id}`}
                        className="h-10 w-10 flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-secondary transition-colors">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </AlertDialogTrigger>
                    <AlertDialogContent className="bg-[#121212] border-border">
                      <AlertDialogHeader>
                        <AlertDialogTitle>Delete "{r.name}"?</AlertDialogTitle>
                        <AlertDialogDescription>All pages and parameters in this recipe will be removed.</AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel className="border-border">Cancel</AlertDialogCancel>
                        <AlertDialogAction data-testid={`confirm-delete-recipe-${r.id}`} onClick={() => remove(r.id)}
                          className="bg-destructive hover:bg-destructive/90 text-white">Delete</AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>

                  <button onClick={() => navigate(`/recipes/${r.id}`)}
                    className="h-10 w-10 flex items-center justify-center text-primary">
                    <ChevronRight className="h-5 w-5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Butonul de Scroll to Top */}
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
