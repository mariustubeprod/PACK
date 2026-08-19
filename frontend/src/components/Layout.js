import { Outlet, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
import { Cpu, LogOut, History, Users, Gauge } from "lucide-react";

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const isAdmin = user?.role === "admin";

  const navItem = (to, label, Icon, testid) => {
    const active = location.pathname === to;
    return (
      <button
        data-testid={testid}
        onClick={() => navigate(to)}
        className={`flex items-center gap-2 h-10 px-3 text-sm font-medium border transition-colors ${
          active
            ? "border-primary/50 bg-primary/10 text-primary"
            : "border-transparent text-muted-foreground hover:text-foreground hover:bg-secondary"
        }`}
      >
        <Icon className="h-4 w-4" /> {label}
      </button>
    );
  };

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 border-b border-border bg-[#0A0A0A]">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-6">
            <button
              data-testid="brand-home-link"
              onClick={() => navigate("/")}
              className="flex items-center gap-3 group"
            >
              <div className="h-9 w-9 flex items-center justify-center bg-primary rounded-sm">
                <Cpu className="h-5 w-5 text-white" />
              </div>
              <div className="text-left leading-tight">
                <div className="font-bold tracking-tight text-base">P.A.C.K.<span className="text-primary"> Development</span></div>
                <div className="text-[10px] uppercase tracking-widest text-muted-foreground font-mono">Recipe Verification</div>
              </div>
            </button>
            <nav className="hidden md:flex items-center gap-1">
              {navItem("/", "Machines", Cpu, "nav-machines")}
              {navItem("/history", "History", History, "nav-history")}
              {navItem("/masterfile", "Masterfile", Gauge, "nav-masterfile")}
              {isAdmin && navItem("/team", "Team", Users, "nav-team")}
            </nav>
          </div>
          <div className="flex items-center gap-4">
            <div className="hidden sm:flex flex-col items-end leading-tight">
              <span className="text-sm text-foreground font-mono" data-testid="current-user-email">{user?.email}</span>
              <span
                data-testid="current-user-role"
                className={`text-[10px] uppercase tracking-widest font-mono ${isAdmin ? "text-primary" : "text-muted-foreground"}`}
              >
                {user?.role}
              </span>
            </div>
            <Button
              data-testid="logout-button"
              variant="outline"
              size="sm"
              onClick={logout}
              className="h-10 gap-2 border-border hover:bg-secondary"
            >
              <LogOut className="h-4 w-4" /> Logout
            </Button>
          </div>
        </div>
        <nav className="md:hidden flex items-center gap-1 px-4 pb-3 border-t border-border pt-2">
          {navItem("/", "Machines", Cpu, "nav-machines-m")}
          {navItem("/history", "History", History, "nav-history-m")}
          {navItem("/masterfile", "Masterfile", Gauge, "nav-masterfile-m")}
          {isAdmin && navItem("/team", "Team", Users, "nav-team-m")}
        </nav>
      </header>
      <main className="max-w-7xl mx-auto px-6 py-8">
        <Outlet />
      </main>
    </div>
  );
}
