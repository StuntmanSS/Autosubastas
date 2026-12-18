import { ShieldAlert } from 'lucide-react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthModal } from './components/AuthModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { OfflineIndicator } from './components/PWAComponents';
import { AuthProvider } from './context/AuthContext';
import { FIREBASE_INIT_ERROR } from './lib/firebase';
import { AccountPage } from './pages/AccountPage';
import { AdminPage } from './pages/AdminPage';
import { AuctionDetailPage } from './pages/AuctionDetailPage';
import { HomePage } from './pages/HomePage';
import { HowItWorksPage } from './pages/HowItWorksPage';
import { PublishPage } from './pages/PublishPage';

export default function App() {
  if (FIREBASE_INIT_ERROR) {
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
            {FIREBASE_INIT_ERROR.message}
          </div>

          <div className="rounded-lg bg-[#F8FAFC] border border-[#DCE3EC] p-4 space-y-2 text-xs text-[#334155]">
            <p className="font-semibold text-[#0F1E36]">Cómo continuar en desarrollo local:</p>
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

  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <div className="min-h-screen flex flex-col bg-[#F4F6F9] text-[#1E293B]">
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
}
