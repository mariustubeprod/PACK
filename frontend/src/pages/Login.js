import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { formatApiErrorDetail } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Cpu, Loader2 } from "lucide-react";

export default function Login() {
  const { login, register } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (mode === "login") await login(email, password);
      else await register(email, password, name);
      navigate("/");
    } catch (err) {
      setError(formatApiErrorDetail(err.response?.data?.detail) || err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      <div className="hidden lg:flex flex-col justify-between p-12 border-r border-border bg-[#0A0A0A] relative overflow-hidden">
        <div className="grid-texture absolute inset-0 opacity-60" />
        <div className="relative flex items-center gap-3">
          <div className="h-10 w-10 flex items-center justify-center bg-primary rounded-sm">
            <Cpu className="h-6 w-6 text-white" />
          </div>
          <span className="font-bold tracking-tight text-lg">P.A.C.K<span className="text-primary"> Development</span></span>
        </div>
        <div className="relative space-y-6">
          <h1 className="text-5xl font-black tracking-tight leading-[1.05]">
            Machine recipe<br />verification,<br /><span className="text-primary">camera-checked.</span>
          </h1>
          <p className="text-muted-foreground max-w-md leading-relaxed">
            Store per-machine recipes across multiple pages. Cross-check every parameter against a photo of the live machine screen using on-device OCR.
          </p>
          <div className="grid grid-cols-3 gap-px bg-border border border-border font-mono text-xs max-w-md">
            {["MACHINES", "RECIPES", "OCR CHECK"].map((t) => (
              <div key={t} className="bg-[#121212] p-4 uppercase tracking-widest text-muted-foreground">{t}</div>
            ))}
          </div>
        </div>
        <div className="relative text-xs text-muted-foreground font-mono">RASPBERRY PI 5 · PADDLEOCR · OFFLINE</div>
      </div>

      <div className="flex items-center justify-center p-6 sm:p-12">
        <form onSubmit={submit} className="w-full max-w-sm space-y-6" data-testid="auth-form">
          <div className="space-y-2">
            <h2 className="text-2xl font-bold tracking-tight">
              {mode === "login" ? "Sign in" : "Create account"}
            </h2>
            <p className="text-sm text-muted-foreground">
              {mode === "login" ? "Access your machine database." : "Register to start building recipes."}
            </p>
          </div>

          {mode === "register" && (
            <div className="space-y-2">
              <Label htmlFor="name">Name</Label>
              <Input id="name" data-testid="name-input" value={name} onChange={(e) => setName(e.target.value)}
                required className="h-12 bg-secondary border-border" placeholder="Operator name" />
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" data-testid="email-input" value={email} onChange={(e) => setEmail(e.target.value)}
              required className="h-12 bg-secondary border-border font-mono" placeholder="you@shop.local" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="password">Password</Label>
            <Input id="password" type="password" data-testid="password-input" value={password} onChange={(e) => setPassword(e.target.value)}
              required className="h-12 bg-secondary border-border font-mono" placeholder="••••••••" />
          </div>

          {error && (
            <div data-testid="auth-error" className="text-sm text-destructive font-mono border border-destructive/40 bg-destructive/10 px-3 py-2">
              {error}
            </div>
          )}

          <Button type="submit" data-testid="auth-submit-button" disabled={busy}
            className="w-full h-12 bg-primary hover:bg-primary/90 text-white font-medium">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : mode === "login" ? "Sign in" : "Create account"}
          </Button>

          <button type="button" data-testid="toggle-auth-mode"
            onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); }}
            className="w-full text-sm text-muted-foreground hover:text-foreground transition-colors">
            {mode === "login" ? "No account? Register" : "Have an account? Sign in"}
          </button>
        </form>
      </div>
    </div>
  );
}
