import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWA';

export const PWAInstallButton: React.FC<{ variant?: 'compact' | 'block' }> = ({
  variant = 'compact',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={
          variant === 'block'
            ? 'inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[#D4D7DC] bg-white px-4 py-2.5 text-sm font-medium text-[#111315] hover:bg-[#F3F4F6] transition-colors whitespace-nowrap'
            : 'inline-flex items-center gap-2 rounded-lg border border-[#D4D7DC] bg-white px-3.5 py-2 text-xs font-medium text-[#111315] hover:bg-[#F3F4F6] transition-colors whitespace-nowrap shrink-0'
        }
      >
        <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Instalar aplicación</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            variant === 'block'
              ? 'inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[#D4D7DC] bg-white px-4 py-2.5 text-sm font-medium text-[#111315] hover:bg-[#F3F4F6] transition-colors whitespace-nowrap'
              : 'inline-flex items-center gap-2 rounded-lg border border-[#D4D7DC] bg-white px-3.5 py-2 text-xs font-medium text-[#111315] hover:bg-[#F3F4F6] transition-colors whitespace-nowrap shrink-0'
          }
        >
          <Share className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Instalar en iPhone / iPad</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
            <div className="w-full max-w-sm rounded-xl bg-white p-6 shadow-xl border border-[#E4E6E8]">
              <div className="flex items-start justify-between gap-4">
                <h3 className="font-display text-lg font-semibold text-[#111315]">
                  Instalar AutoSubastas en iOS
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 text-[#555D66] hover:text-[#111315]"
                  aria-label="Cerrar instrucciones"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <ol className="mt-4 space-y-2.5 text-sm text-[#4A5159] list-decimal pl-5">
                <li>
                  Pulsa el botón <strong>Compartir</strong> en la barra inferior de Safari.
                </li>
                <li>
                  Desplázate y selecciona <strong>Añadir a pantalla de inicio</strong>.
                </li>
                <li>
                  Confirma con <strong>Añadir</strong> para abrir AutoSubastas como app nativa.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-6 w-full rounded-lg bg-[#111315] py-2.5 text-sm font-medium text-white hover:bg-[#272B30] transition-colors"
              >
                Entendido
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 right-4 sm:right-auto z-50 rounded-lg bg-[#111315] px-4 py-2.5 text-xs font-medium text-white shadow-lg border border-white/15"
    >
      Sin conexión a Internet — Mostrando datos en caché. Las pujas requieren conexión activa.
    </div>
  );
};
