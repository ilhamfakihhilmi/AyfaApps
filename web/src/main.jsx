import { Component, StrictMode, Suspense, lazy, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppProvider, useApp } from './app/AppContext';
import { AppShell } from './app/AppShell';
import { OnboardingPage } from './features/onboarding/OnboardingPage';
import { BerandaPage } from './features/beranda/BerandaPage';
import { PageSkeleton } from './components/UI';
import { SplashLoader } from './components/SplashLoader';
import { GlobalActivityLoader } from './components/GlobalActivityLoader';
import { UpdateBanner } from './components/UpdateBanner';
import './index.css';

const KeuanganPage = lazy(() => import('./features/keuangan/KeuanganPage').then((m) => ({ default: m.KeuanganPage })));
const GoalPage = lazy(() => import('./features/goal/GoalPage').then((m) => ({ default: m.GoalPage })));
const KalenderPage = lazy(() => import('./features/kalender/KalenderPage').then((m) => ({ default: m.KalenderPage })));
const MaintenancePage = lazy(() => import('./features/maintenance/MaintenancePage').then((m) => ({ default: m.MaintenancePage })));
const BerduaPage = lazy(() => import('./features/berdua/BerduaPage').then((m) => ({ default: m.BerduaPage })));
const PraktisPage = lazy(() => import('./features/praktis/PraktisPage').then((m) => ({ default: m.PraktisPage })));
const SiKecilPage = lazy(() => import('./features/sikecil/SiKecilPage').then((m) => ({ default: m.SiKecilPage })));
const IbadahPage = lazy(() => import('./features/ibadah/IbadahPage').then((m) => ({ default: m.IbadahPage })));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60,
      retry: (failureCount, err) =>
        failureCount < 1 && ![400, 401, 403, 404, 429, 503].includes(err?.status),
      refetchOnWindowFocus: false,
    },
  },
});

function ProtectedRoutes() {
  const { user, family, bootLoading } = useApp();
  const [minSplashDone, setMinSplashDone] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setMinSplashDone(true), 1450);
    return () => clearTimeout(timer);
  }, []);

  const showSplash = bootLoading || !minSplashDone;

  return (
    <>
      {!bootLoading && (
        !user || !family ? (
          <Routes>
            <Route path="*" element={<OnboardingPage />} />
          </Routes>
        ) : (
          <Suspense fallback={<PageSkeleton />}>
            <Routes>
              <Route element={<AppShell />}>
                <Route path="/" element={<BerandaPage />} />
                <Route path="/keuangan" element={<KeuanganPage />} />
                <Route path="/goal" element={<GoalPage />} />
                <Route path="/kalender" element={<KalenderPage />} />
                <Route path="/maintenance" element={<MaintenancePage />} />
                <Route path="/berdua" element={<BerduaPage />} />
                <Route path="/si-kecil" element={<SiKecilPage />} />
                <Route path="/ibadah" element={<IbadahPage />} />
                <Route path="/praktis" element={<PraktisPage />} />
                <Route path="/onboarding" element={<OnboardingPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </Suspense>
        )
      )}
      <GlobalActivityLoader />
      <UpdateBanner />
      <SplashLoader visible={showSplash} />
    </>
  );
}

class AppErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      message: error?.message || 'Terjadi kesalahan tampilan.',
    };
  }

  componentDidCatch() {
    // Error handled by fallback UI
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-cream dark:bg-dark-bg flex items-center justify-center p-5">
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-dark-card border border-slate-200/80 dark:border-dark-border shadow-xl p-6 text-center space-y-4">
            <h1 className="text-lg font-extrabold text-teal-deep dark:text-teal-200">
              Terjadi kendala tampilan
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full min-h-[46px] rounded-2xl bg-teal-deep hover:bg-teal-mid text-white text-sm font-bold transition-colors"
            >
              Muat Ulang
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppErrorBoundary>
          <AppProvider>
            <ProtectedRoutes />
          </AppProvider>
        </AppErrorBoundary>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>
);
