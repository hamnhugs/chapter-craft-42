import { lazyFresh } from "@/lib/lazyFresh";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, Suspense, useEffect, useState } from "react";
import { HashRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { isNativeShell } from "@/lib/nativeShell";
import { passwordReset } from "@/lib/account";
import { AppProvider } from "@/context/AppContext";
import { ChatProvider } from "@/context/ChatContext";
import { ThemeProvider } from "@/context/ThemeContext";
import ThemeAmbient from "@/components/themes/ThemeAmbient";
import { useAuth } from "@/hooks/useAuth";
import ErrorBoundary from "@/components/ErrorBoundary";
import Index from "./pages/Index";
import Auth from "./pages/Auth";
// Non-critical routes are code-split so the initial bundle only carries Index/Auth
const MemoryGuide = lazyFresh(() => import("./pages/MemoryGuide"));
const NewPassword = lazyFresh(() => import("./pages/NewPassword"));
const Admin = lazyFresh(() => import("./pages/Admin"));
const PaymentSuccess = lazyFresh(() => import("./pages/PaymentSuccess"));
const ModelExplorer = lazyFresh(() => import("./pages/ModelExplorer"));
const NotFound = lazyFresh(() => import("./pages/NotFound"));

/**
 * Dev-only measuring instrument for the Workspace viewer (#/workspace-lab).
 *
 * `import.meta.env.DEV` is statically replaced by Vite, so in a production
 * build this whole expression folds to `null`, the `import()` sits in dead code
 * and Rollup drops it from the module graph — the page is not merely
 * unreachable in production, its chunk is never emitted.
 *
 * Measured, both directions: a production build emits no WorkspaceLab chunk and
 * contains zero occurrences of "workspace-lab", "lab-artifact" or the lab's
 * fixture text, while every other lazy route still leaves its path string and a
 * named chunk behind. The same build with NODE_ENV=development emits
 * `assets/WorkspaceLab-*.js` and all of those strings — so the grep is capable
 * of finding it, and the absence above is the gate working rather than a grep
 * that never matches.
 *
 * Re-verify with `npm run build`, then grep `dist/` for "workspace-lab". Note
 * `vite build --mode development` is NOT a control: `vite build` pins
 * NODE_ENV=production, so DEV stays false and the string is absent for the
 * wrong reason.
 *
 * Deliberately NOT wrapped in ProtectedRoute: the reason this route exists is
 * that every other surface is behind the auth wall, which makes the layout
 * invariants in this feature unverifiable in a real browser.
 */
const WorkspaceLab = import.meta.env.DEV ? lazy(() => import("./pages/WorkspaceLab")) : null;

/** Dev-only look at the arena shell and the card collection without a
 *  session (#/arena-lab). Same gate, same reasoning as WorkspaceLab above. */
const ArenaLab = import.meta.env.DEV ? lazy(() => import("./pages/ArenaLab")) : null;

const queryClient = new QueryClient();

/** Signed out at the front door: back to the page a stranger sees, which lives in
 *  index.html, not in the app. Anywhere deeper, or in the phone app: sign in. */
const SignedOut: React.FC = () => {
  const { pathname } = useLocation();
  const front = pathname === "/" && !passwordReset.due() && !isNativeShell && window.top === window
    && !window.matchMedia("(display-mode: standalone)").matches && !!window.__ccFonts;
  useEffect(() => {
    if (!front) return;
    try { sessionStorage.setItem("cc-front", "1"); } catch { /* the gate looks at the session itself */ }
    window.location.replace(window.location.pathname);
  }, [front]);
  return front ? null : <Navigate to="/auth" replace />;
};

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading } = useAuth();
  const [resetting, setResetting] = useState(passwordReset.due);
  if (loading) return <div className="flex items-center justify-center h-dvh text-muted-foreground">Loading…</div>;
  if (!user) return <SignedOut />;
  if (resetting) return <NewPassword onDone={() => { passwordReset.done(); setResetting(false); }} />;
  return <>{children}</>;
};

const AuthRoute: React.FC = () => {
  const { user, loading } = useAuth();
  if (loading) return <div className="flex items-center justify-center h-dvh text-muted-foreground">Loading…</div>;
  if (user) return <Navigate to="/" replace />;
  return <Auth />;
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <ThemeProvider>
      <TooltipProvider>
        <ThemeAmbient />
        <Toaster />
        <Sonner />
        <ErrorBoundary>
        <HashRouter>
          <AppProvider>
            <ChatProvider>
              {/* Fallback mirrors the ProtectedRoute loading state so chunk loads look identical */}
              <Suspense fallback={<div className="flex items-center justify-center h-dvh text-muted-foreground">Loading…</div>}>
              <Routes>
                <Route path="/auth" element={<AuthRoute />} />
                {/* /admin has its own self-contained login gate — not wrapped in ProtectedRoute */}
                <Route path="/admin" element={<Admin />} />
                {/* Dev only. `WorkspaceLab` is `null` in a production build, and
                    React Router skips non-element children, so this line has no
                    effect there. */}
                {WorkspaceLab && <Route path="/workspace-lab" element={<WorkspaceLab />} />}
                {ArenaLab && <Route path="/arena-lab" element={<ArenaLab />} />}
                <Route
                  path="/memory-guide"
                  element={
                    <ProtectedRoute>
                      <MemoryGuide />
                    </ProtectedRoute>
                  }
                />
                {/* The old controls tour folded into the notes guide. */}
                <Route path="/wiki-controls-guide" element={<Navigate to="/memory-guide" replace />} />
                <Route
                  path="/models"
                  element={
                    <ProtectedRoute>
                      <ModelExplorer />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/payment-success"
                  element={
                    <ProtectedRoute>
                      <PaymentSuccess />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/"
                  element={
                    <ProtectedRoute>
                      <Index />
                    </ProtectedRoute>
                  }
                />
                <Route path="*" element={<NotFound />} />
              </Routes>
              </Suspense>
            </ChatProvider>
          </AppProvider>
        </HashRouter>
        </ErrorBoundary>
      </TooltipProvider>
    </ThemeProvider>
  </QueryClientProvider>
);

export default App;
