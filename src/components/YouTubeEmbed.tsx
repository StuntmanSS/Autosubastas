import React, { useState } from 'react';
import { ExternalLink, PlayCircle, AlertCircle } from 'lucide-react';
import {
  buildYouTubeEmbedUrl,
  buildYouTubeWatchUrl,
  isValidYouTubeVideoId,
} from '../lib/youtube';

interface YouTubeEmbedProps {
  videoId?: string | null;
  vehicleTitle: string;
}

/**
 * Reproductor oficial y seguro de YouTube (youtube-nocookie.com) en relación 16:9.
 * Nunca inyecta HTML arbitrario; solo construye la URL desde un ID validado de 11 caracteres.
 */
export const YouTubeEmbed: React.FC<YouTubeEmbedProps> = ({ videoId, vehicleTitle }) => {
  const [hasLoadError, setHasLoadError] = useState(false);

  if (!videoId || !isValidYouTubeVideoId(videoId)) {
    return null;
  }

  const embedUrl = buildYouTubeEmbedUrl(videoId);
  const watchUrl = buildYouTubeWatchUrl(videoId);
  if (!embedUrl || !watchUrl) return null;

  return (
    <section className="rounded-xl bg-white border border-[#DCE3EC] p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <PlayCircle className="h-5 w-5 text-[#C2410C] shrink-0" aria-hidden="true" />
          <h2 className="font-display text-xl font-semibold text-[#0F1E36]">
            Vídeo del vehículo
          </h2>
        </div>
        <a
          href={watchUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F1E36] hover:text-[#C2410C] transition-colors"
        >
          <span>Abrir en YouTube</span>
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      </div>

      {hasLoadError ? (
        <div className="rounded-lg bg-[#FFFBEB] border border-[#FDE68A] p-5 text-sm text-[#92400E] space-y-2">
          <div className="flex items-center gap-2 font-semibold">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>No se ha podido cargar el reproductor integrado</span>
          </div>
          <p className="text-xs leading-relaxed">
            Es posible que el propietario haya cambiado la privacidad del vídeo a privado, lo haya
            eliminado en YouTube o haya restringido su inserción externa.
          </p>
          <a
            href={watchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md bg-[#0F1E36] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#1A2F50]"
          >
            <span>Comprobar enlace en YouTube</span>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-[#DCE3EC] bg-[#0F1E36] aspect-video">
          <iframe
            src={embedUrl}
            title={`Vídeo del vehículo: ${vehicleTitle}`}
            className="h-full w-full"
            loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            onError={() => setHasLoadError(true)}
          />
        </div>
      )}

      <p className="text-[11px] text-[#64748B] leading-relaxed">
        El vídeo se reproduce directamente desde YouTube (no se almacena en AutoSubastas). Si el
        reproductor muestra que el vídeo no está disponible, puede deberse a que su propietario lo
        haya marcado como privado o eliminado en YouTube.
      </p>
    </section>
  );
};
