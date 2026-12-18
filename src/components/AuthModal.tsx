import React, { useState } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export const AuthModal: React.FC = () => {
  const {
    authModalOpen,
    authModalReason,
    closeAuthModal,
    signInWithGoogle,
    authLoading,
    isLocalPreview,
    previewPersona,
    setPreviewPersona,
  } = useAuth();
  const [error, setError] = useState<string | null>(null);

  if (!authModalOpen) return null;

  const handleGoogleLogin = async () => {
    setError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('popup-closed-by-user')) {
        setError('Has cerrado la ventana de acceso antes de completar el inicio de sesión.');
      } else if (msg.includes('popup-blocked')) {
        setError('El navegador bloqueó la ventana emergente. Permite ventanas emergentes para iniciar sesión.');
      } else {
        setError(msg || 'No se pudo completar el acceso con Google. Inténtalo de nuevo.');
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md rounded-xl bg-white border border-[#E4E6E8] p-7 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="auth-modal-title"
              className="font-display text-2xl font-semibold text-[#111315]"
            >
              {isLocalPreview ? 'Acceso en modo previsualización' : 'Accede a AutoSubastas'}
            </h2>
            <p className="mt-1.5 text-sm text-[#555D66]">
              {isLocalPreview
                ? 'La autenticación real de Firebase está desactivada. Selecciona un perfil ficticio local para explorar la interfaz en solo lectura.'
                : authModalReason ||
                  'Inicia sesión o crea tu cuenta verificada para pujar, seguir lotes y publicar vehículos.'}
            </p>
          </div>
          <button
            type="button"
            onClick={closeAuthModal}
            className="p-1.5 text-[#555D66] hover:text-[#111315] rounded-lg"
            aria-label="Cerrar ventana de acceso"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {isLocalPreview ? (
          <div className="mt-6 space-y-2.5">
            <button
              type="button"
              onClick={() => setPreviewPersona('user')}
              className={`w-full rounded-lg border px-4 py-3 text-left text-sm transition-colors ${
                previewPersona === 'user'
                  ? 'border-[#0F1E36] bg-[#EDF1F7] font-semibold text-[#0F1E36]'
                  : 'border-[#DCE3EC] bg-white text-[#1E293B] hover:bg-[#F4F6F9]'
              }`}
            >
              <span className="block font-semibold">Usuario demo (Carlos Mendoza)</span>
              <span className="block text-xs text-[#64748B] mt-0.5">
                Explorar Mi cuenta, pujas, seguimiento, anuncios y asistente de publicación.
              </span>
            </button>
            <button
              type="button"
              onClick={() => setPreviewPersona('admin')}
              className={`w-full rounded-lg border px-4 py-3 text-left text-sm transition-colors ${
                previewPersona === 'admin'
                  ? 'border-[#0F1E36] bg-[#EDF1F7] font-semibold text-[#0F1E36]'
                  : 'border-[#DCE3EC] bg-white text-[#1E293B] hover:bg-[#F4F6F9]'
              }`}
            >
              <span className="block font-semibold">Administrador demo (Dirección TURBO)</span>
              <span className="block text-xs text-[#64748B] mt-0.5">
                Explorar las 7 secciones del Panel de Administración en modo solo lectura.
              </span>
            </button>
            <button
              type="button"
              onClick={() => setPreviewPersona('visitor')}
              className={`w-full rounded-lg border px-4 py-3 text-left text-sm transition-colors ${
                previewPersona === 'visitor'
                  ? 'border-[#0F1E36] bg-[#EDF1F7] font-semibold text-[#0F1E36]'
                  : 'border-[#DCE3EC] bg-white text-[#1E293B] hover:bg-[#F4F6F9]'
              }`}
            >
              <span className="block font-semibold">Visitante sin sesión</span>
              <span className="block text-xs text-[#64748B] mt-0.5">
                Explorar catálogo público y fichas completas como visitante anónimo.
              </span>
            </button>
          </div>
        ) : (
          <>
            <div className="mt-6 space-y-4">
              <button
                type="button"
                disabled={authLoading}
                onClick={() => void handleGoogleLogin()}
                className="flex w-full items-center justify-center gap-3 rounded-lg bg-[#111315] px-5 py-3 text-sm font-medium text-white hover:bg-[#272B30] disabled:opacity-60 transition-colors min-h-[46px]"
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#FFFFFF"
                    d="M21.35 11.1h-9.18v2.92h5.27c-.23 1.24-.92 2.29-1.97 3l3.18 2.47c1.86-1.71 2.93-4.24 2.93-7.24 0-.7-.06-1.37-.23-2.15z"
                  />
                  <path
                    fill="#E5E7EB"
                    d="M12.17 22c2.65 0 4.88-.88 6.51-2.38l-3.18-2.47c-.88.59-2 .94-3.33.94-2.56 0-4.73-1.73-5.51-4.06H3.38v2.55C5 19.8 8.32 22 12.17 22z"
                  />
                  <path
                    fill="#D1D5DB"
                    d="M6.66 14.03a5.88 5.88 0 0 1 0-3.79V7.69H3.38a9.9 9.9 0 0 0 0 8.89l3.28-2.55z"
                  />
                  <path
                    fill="#FFFFFF"
                    d="M12.17 6.18c1.44 0 2.74.5 3.76 1.47l2.82-2.82C17.04 3.24 14.82 2.27 12.17 2.27 8.32 2.27 5 4.47 3.38 7.69l3.28 2.55c.78-2.33 2.95-4.06 5.51-4.06z"
                  />
                </svg>
                <span>{authLoading ? 'Verificando acceso...' : 'Continuar con Google'}</span>
              </button>

              {error && (
                <p className="rounded-lg bg-[#FEF2F2] border border-[#FECACA] px-3.5 py-2.5 text-xs text-[#991B1B]">
                  {error}
                </p>
              )}
            </div>

            <div className="mt-6 pt-5 border-t border-[#E4E6E8] space-y-2.5">
              <div className="flex items-start gap-2.5 text-xs text-[#555D66]">
                <ShieldCheck className="h-4 w-4 text-[#111315] shrink-0 mt-0.5" aria-hidden="true" />
                <p>
                  Si es tu primera vez, crearemos automáticamente tu perfil de <strong>usuario registrado</strong> con
                  correo verificado y tus datos personales aislados de forma privada.
                </p>
              </div>
              <p className="text-xs text-[#6B7280]">
                Registro 100 % gratuito durante la fase de lanzamiento. Sin comisiones para compradores ni vendedores.
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
