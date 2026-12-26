import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppProvider, useApp } from './app/AppContext';
import { AppShell } from './app/AppShell';
import { OnboardingPage } from './features/onboarding/OnboardingPage';
import { BerandaPage } from './features/beranda/BerandaPage';
import { KeuanganPage } from './features/keuangan/KeuanganPage';
import { GoalPage } from './features/goal/GoalPage';
import { KalenderPage } from './features/kalender/KalenderPage';
import { MaintenancePage } from './features/maintenance/MaintenancePage';
import { BerduaPage } from './features/berdua/BerduaPage';
import { PraktisPage } from './features/praktis/PraktisPage';
import { AyFaLogo } from './components/UI';
import './index.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 30,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function ProtectedRoutes() {
  const { user, family, bootLoading } = useApp();

  if (bootLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-cream dark:bg-dark-bg gap-3">
        <AyFaLogo size={52} />
        <p className="text-sm font-semibold text-teal-deep dark:text-teal-200 animate-pulse">Memuat ruang keluarga AyFa...</p>
      </div>
    );
  }

  if (!user || !family) {
    return (
      <Routes>
        <Route path="*" element={<OnboardingPage />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/" element={<BerandaPage />} />
        <Route path="/keuangan" element={<KeuanganPage />} />
        <Route path="/goal" element={<GoalPage />} />
        <Route path="/kalender" element={<KalenderPage />} />
        <Route path="/maintenance" element={<MaintenancePage />} />
        <Route path="/berdua" element={<BerduaPage />} />
        <Route path="/praktis" element={<PraktisPage />} />
        <Route path="/onboarding" element={<OnboardingPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppProvider>
          <ProtectedRoutes />
        </AppProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>
);
