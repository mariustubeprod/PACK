import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import api, { formatApiErrorDetail } from "@/lib/api";
import { toast } from "sonner";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Users, Plus, Trash2, Loader2, ShieldCheck, User as UserIcon } from "lucide-react";

export default function Team() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [users, setUsers] = useState(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", password: "", role: "operator" });
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const { data } = await api.get("/users");
      setUsers(data);
    } catch (e) {
      if (e.response?.status === 403) { toast.error("Admin access required"); navigate("/"); return; }
      toast.error("Failed to load users");
      setUsers([]);
    }
  };

  useEffect(() => {
    if (user && user.role !== "admin") { navigate("/"); return; }
    load();
    /* eslint-disable-next-line */
  }, []);

  const create = async () => {
    if (!form.name.trim() || !form.email.trim() || !form.password.trim()) {
      toast.error("All fields required"); return;
    }
    setBusy(true);
    try {
      await api.post("/users", form);
      toast.success(`${form.role} account created`);
      setForm({ name: "", email: "", password: "", role: "operator" });
      setOpen(false);
      load();
    } catch (e) {
      toast.error(formatApiErrorDetail(e.response?.data?.detail));
    } finally { setBusy(false); }
  };

  const remove = async (id) => {
    try { await api.delete(`/users/${id}`); toast.success("User removed"); load(); }
    catch (e) { toast.error(formatApiErrorDetail(e.response?.data?.detail)); }
  };

  return (
    <div className="space-y-8">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <div className="text-xs font-mono uppercase tracking-widest text-primary mb-2">Access</div>
          <h1 className="text-4xl sm:text-5xl font-black tracking-tight flex items-center gap-3">
            <Users className="h-9 w-9 text-primary" /> Team
          </h1>
          <p className="text-muted-foreground mt-2">Manage admin and operator accounts.</p>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button data-testid="add-user-button" className="h-14 px-6 bg-primary hover:bg-primary/90 text-white gap-2">
              <Plus className="h-5 w-5" /> New User
            </Button>
          </DialogTrigger>
          <DialogContent className="bg-[#121212] border-border">
            <DialogHeader><DialogTitle>Create account</DialogTitle></DialogHeader>
            <div className="space-y-4 py-2">
              <div className="space-y-2">
                <Label>Name</Label>
                <Input data-testid="user-name-input" value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Jane Operator" className="h-12 bg-secondary border-border" />
              </div>
              <div className="space-y-2">
                <Label>Email</Label>
                <Input data-testid="user-email-input" type="email" value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="jane@shop.io" className="h-12 bg-secondary border-border font-mono" />
              </div>
              <div className="space-y-2">
                <Label>Password</Label>
                <Input data-testid="user-password-input" type="text" value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  placeholder="Set a password" className="h-12 bg-secondary border-border font-mono" />
              </div>
              <div className="space-y-2">
                <Label>Role</Label>
                <Select value={form.role} onValueChange={(v) => setForm({ ...form, role: v })}>
                  <SelectTrigger data-testid="user-role-select" className="h-12 bg-secondary border-border">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-[#121212] border-border">
                    <SelectItem value="operator" data-testid="role-operator">Operator</SelectItem>
                    <SelectItem value="admin" data-testid="role-admin">Admin</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <Button data-testid="save-user-button" onClick={create} disabled={busy}
                className="bg-primary hover:bg-primary/90 text-white">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Create"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {users === null ? (
        <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
      ) : (
        <div className="border border-border divide-y divide-border" data-testid="users-list">
          {users.map((u) => (
            <div key={u.id} data-testid={`user-row-${u.id}`}
              className="flex items-center gap-4 p-5 bg-[#121212] hover:bg-[#161616] transition-colors">
              <div className="h-11 w-11 flex items-center justify-center bg-secondary border border-border">
                {u.role === "admin" ? <ShieldCheck className="h-5 w-5 text-primary" /> : <UserIcon className="h-5 w-5 text-muted-foreground" />}
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-semibold truncate">{u.name}</div>
                <div className="text-xs font-mono text-muted-foreground truncate">{u.email}</div>
              </div>
              <Badge className={u.role === "admin"
                ? "bg-primary/15 text-primary border border-primary/40"
                : "bg-secondary text-muted-foreground border border-border"}>
                {u.role}
              </Badge>
              {u.id === user?.id ? (
                <span className="text-xs font-mono text-muted-foreground w-10 text-center">you</span>
              ) : (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <button data-testid={`delete-user-${u.id}`}
                      className="h-10 w-10 flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-secondary transition-colors">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </AlertDialogTrigger>
                  <AlertDialogContent className="bg-[#121212] border-border">
                    <AlertDialogHeader>
                      <AlertDialogTitle>Remove "{u.name}"?</AlertDialogTitle>
                      <AlertDialogDescription>This account will no longer be able to sign in.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel className="border-border">Cancel</AlertDialogCancel>
                      <AlertDialogAction data-testid={`confirm-delete-user-${u.id}`} onClick={() => remove(u.id)}
                        className="bg-destructive hover:bg-destructive/90 text-white">Remove</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
