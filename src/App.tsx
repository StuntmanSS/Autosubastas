import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthModal } from './components/AuthModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { OfflineIndicator } from './components/PWAComponents';
import { AuthProvider } from './context/AuthContext';
import { AccountPage } from './pages/AccountPage';
import { AdminPage } from './pages/AdminPage';
import { AuctionDetailPage } from './pages/AuctionDetailPage';
import { HomePage } from './pages/HomePage';
import { HowItWorksPage } from './pages/HowItWorksPage';
import { PublishPage } from './pages/PublishPage';

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <div className="min-h-screen flex flex-col bg-[#F8F8F6] text-[#111315]">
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
