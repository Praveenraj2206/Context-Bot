import React, { createContext, useContext, useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import Sidebar from "../components/Sidebar";
import { SessionsProvider } from "../context/SessionsContext";

const LayoutContext = createContext({ openSidebar: () => {} });
export const useLayout = () => useContext(LayoutContext);

export default function AppLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();

  useEffect(() => setMobileOpen(false), [location.pathname]);

  return (
    <SessionsProvider>
      <LayoutContext.Provider value={{ openSidebar: () => setMobileOpen(true) }}>
        <div className="flex h-[100dvh] w-full overflow-hidden bg-ink-900 text-slate-200">
          <div className="hidden w-72 shrink-0 md:block">
            <Sidebar />
          </div>
          {mobileOpen && (
            <div className="fixed inset-0 z-40 md:hidden">
              <div className="absolute inset-0 bg-black/60 backdrop-blur-sm animate-fade-in" onClick={() => setMobileOpen(false)} />
              <div className="absolute inset-y-0 left-0 w-[min(85vw,300px)] animate-fade-up">
                <Sidebar onNavigate={() => setMobileOpen(false)} />
              </div>
            </div>
          )}
          <main className="relative flex min-w-0 flex-1 flex-col">
            <Outlet />
          </main>
        </div>
      </LayoutContext.Provider>
    </SessionsProvider>
  );
}
