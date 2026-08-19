import "@/App.css";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { Toaster } from "@/components/ui/sonner";
import Login from "@/pages/Login";
import Layout from "@/components/Layout";
import Machines from "@/pages/Machines";
import MachineDetail from "@/pages/MachineDetail";
import RecipeDetail from "@/pages/RecipeDetail";
import VerifyPage from "@/pages/VerifyPage";
import History from "@/pages/History";
import Team from "@/pages/Team";
import Masterfile from "@/pages/Masterfile";
import { Loader2 } from "lucide-react";

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading || user === null) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

function App() {
  return (
    <div className="App grid-texture">
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route
              element={
                <ProtectedRoute>
                  <Layout />
                </ProtectedRoute>
              }
            >
              <Route path="/" element={<Machines />} />
              <Route path="/machines/:machineId" element={<MachineDetail />} />
              <Route path="/recipes/:recipeId" element={<RecipeDetail />} />
              <Route path="/recipes/:recipeId/verify/:pageId" element={<VerifyPage />} />
              <Route path="/history" element={<History />} />
              <Route path="/masterfile" element={<Masterfile />} />
              <Route path="/team" element={<Team />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
        <Toaster position="top-right" theme="dark" />
      </AuthProvider>
    </div>
  );
}

export default App;
