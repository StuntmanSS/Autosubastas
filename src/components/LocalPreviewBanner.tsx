import React from 'react';
import { Eye, LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { LOCAL_PREVIEW_BANNER_TEXT, type PreviewPersona } from '../lib/previewMode';

const PERSONA_OPTIONS: Array<{ value: PreviewPersona; label: string }> = [
  { value: 'visitor', label: 'Visitante' },
  { value: 'user', label: 'Usuario' },
  { value: 'admin', label: 'Administrador' },
];

export const LocalPreviewBanner: React.FC = () => {
  const {
    isLocalPreview,
    isLocalPreviewForcedByEnv,
    previewPersona,
    setPreviewPersona,
    exitLocalPreview,
  } = useAuth();

  if (!isLocalPreview) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="local-preview-banner"
      className="sticky top-0 z-50 bg-[#9A3412] text-white border-b border-[#7C2D12] shadow-sm"
    >
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-2 flex flex-col md:flex-row md:items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 font-semibold tracking-wide">
          <Eye className="h-4 w-4 shrink-0 text-[#FED7AA]" aria-hidden="true" />
          <span>{LOCAL_PREVIEW_BANNER_TEXT}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            className="inline-flex items-center rounded-md bg-black/20 p-0.5"
            role="group"
            aria-label="Cambiar perfil de vista en previsualización"
          >
            {PERSONA_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setPreviewPersona(opt.value)}
                className={`rounded px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  previewPersona === opt.value
                    ? 'bg-white text-[#0F1E36]'
                    : 'text-[#FFEDD5] hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {!isLocalPreviewForcedByEnv && (
            <button
              type="button"
              onClick={exitLocalPreview}
              className="inline-flex items-center gap-1 rounded-md border border-white/30 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/20 transition-colors"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Salir</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
