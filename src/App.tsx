import React, { useEffect, useState } from 'react';
import { Eye, ShieldAlert } from 'lucide-react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthModal } from './components/AuthModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { LocalPreviewBanner } from './components/LocalPreviewBanner';
import { OfflineIndicator } from './components/PWAComponents';
import { AuthProvider } from './context/AuthContext';
import {
  enableLocalPreviewSession,
  isLocalPreviewAllowedInEnv,
  isLocalPreviewEnabled,
} from './lib/previewMode';
import { AccountPage } from './pages/AccountPage';
import { AdminPage } from './pages/AdminPage';
import { AuctionDetailPage } from './pages/AuctionDetailPage';
import { HomePage } from './pages/HomePage';
import { HowItWorksPage } from './pages/HowItWorksPage';
import { PublishPage } from './pages/PublishPage';

const AppShell: React.FC = () => (
  <ErrorBoundary>
    <AuthProvider>
      <BrowserRouter>
        <div className="min-h-screen flex flex-col bg-[#F4F6F9] text-[#1E293B]">
          <LocalPreviewBanner />
          <Header />
          <div className="flex-1">
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/subasta/:slugOrId" element={<AuctionDetailPage />} />
              <Route path="/publicar" element={<PublishPage />} />
              <Route path="/mi-cuenta" element={<AccountPage />} />
              <Route path="/admin" element={<AdminPage />} />
              <Route path="/como-funciona" element={<HowItWorksPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </div>
          <Footer />
          <AuthModal />
          <OfflineIndicator />
        </div>
      </BrowserRouter>
    </AuthProvider>
  </ErrorBoundary>
);

const FirebaseRuntimeGate: React.FC = () => {
  const [ready, setReady] = useState(false);
  const [initErrorMessage, setInitErrorMessage] = useState<string | null>(null);
  const canPreviewInEnv = isLocalPreviewAllowedInEnv();

  useEffect(() => {
    let active = true;
    void import('./lib/firebase')
      .then((mod) => {
        if (!active) return;
        setInitErrorMessage(mod.FIREBASE_INIT_ERROR ? mod.FIREBASE_INIT_ERROR.message : null);
        setReady(true);
      })
      .catch((err) => {
        if (!active) return;
        setInitErrorMessage(
          err instanceof Error ? err.message : 'Error inicializando el entorno Firebase.'
        );
        setReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleEnterLocalPreview = () => {
    if (!enableLocalPreviewSession('admin')) return;
    window.location.reload();
  };

  if (!ready) {
    return (
      <div className="min-h-screen bg-[#F4F6F9] flex items-center justify-center p-6">
        <div className="h-8 w-8 rounded-full border-2 border-[#0F1E36] border-t-transparent animate-spin" />
      </div>
    );
  }

  if (initErrorMessage) {
    return (
      <div className="min-h-screen bg-[#F4F6F9] text-[#1E293B] flex items-center justify-center p-6">
        <div className="max-w-xl w-full rounded-xl bg-white border border-[#DCE3EC] p-6 sm:p-8 shadow-sm space-y-5">
          <div className="flex items-start gap-3">
            <div className="rounded-lg bg-[#FEF2F2] border border-[#FECACA] p-2.5 text-[#991B1B] shrink-0">
              <ShieldAlert className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#C2410C]">
                AutoSubastas · Aislamiento de entornos
              </p>
              <h1 className="mt-1 font-display text-xl font-bold text-[#0F1E36]">
                Entorno de desarrollo detenido por seguridad
              </h1>
            </div>
          </div>

          <p className="text-sm text-[#334155] leading-relaxed">
            La inicialización de Firebase se ha bloqueado deliberadamente porque esta sesión se está
            ejecutando en modo desarrollo sin un proyecto Firebase Spark independiente configurado.
            El entorno de desarrollo nunca se conecta automáticamente a producción.
          </p>

          <div className="rounded-lg bg-[#FEF2F2] border border-[#FECACA] p-3.5 text-xs text-[#991B1B] leading-relaxed">
            {initErrorMessage}
          </div>

          {canPreviewInEnv && (
            <div className="rounded-lg bg-[#FFF7ED] border border-[#FED7AA] p-4 space-y-3">
              <p className="text-xs text-[#7C2D12] leading-relaxed">
                Si solo deseas explorar la interfaz visualmente con datos ficticios locales{' '}
                <strong>sin inicializar Firebase ni realizar conexiones</strong>, puedes activar el
                modo previsualización de solo lectura:
              </p>
              <button
                type="button"
                onClick={handleEnterLocalPreview}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#C2410C] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#9A3412] transition-colors min-h-[44px]"
              >
                <Eye className="h-4 w-4" aria-hidden="true" />
                <span>Abrir en modo previsualización local (datos ficticios)</span>
              </button>
            </div>
          )}

          <div className="rounded-lg bg-[#F8FAFC] border border-[#DCE3EC] p-4 space-y-2 text-xs text-[#334155]">
            <p className="font-semibold text-[#0F1E36]">Cómo conectar un proyecto Firebase local:</p>
            <ol className="list-decimal list-inside space-y-1.5">
              <li>
                Crea un proyecto Firebase Spark gratuito independiente para desarrollo y despliega{' '}
                <code className="font-mono text-[#0F1E36]">firestore.dev.rules</code>.
              </li>
              <li>
                Copia las variables <code className="font-mono text-[#0F1E36]">VITE_FIREBASE_DEV_*</code>{' '}
                de <code className="font-mono text-[#0F1E36]">.env.example</code> a{' '}
                <code className="font-mono text-[#0F1E36]">.env.local</code> y reinicia el servidor.
              </li>
              <li>
                Para ejecutar la versión de producción compilada, utiliza{' '}
                <code className="font-mono text-[#0F1E36]">npm run build</code> y{' '}
                <code className="font-mono text-[#0F1E36]">npm run preview</code>.
              </li>
            </ol>
          </div>
        </div>
      </div>
    );
  }

  return <AppShell />;
};

export default function App() {
  // Decisión previa a cualquier importación del SDK de Firebase:
  // en modo previsualización local nunca se evalúa src/lib/firebase.ts.
  if (isLocalPreviewEnabled()) {
    return <AppShell />;
  }
  return <FirebaseRuntimeGate />;
}
