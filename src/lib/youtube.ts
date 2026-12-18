/**
 * Validador y normalizador estricto de enlaces de YouTube para AutoSubastas.
 *
 * Seguridad:
 * - Solo admite dominios oficiales de YouTube (youtube.com, www.youtube.com,
 *   m.youtube.com, music.youtube.com, youtu.be, www.youtube-nocookie.com).
 * - Rechaza cualquier HTML, <iframe>, <script>, esquemas javascript:/data: o dominios ajenos.
 * - Extrae exclusivamente el identificador de vídeo de 11 caracteres [a-zA-Z0-9_-]{11}.
 * - Genera un embed seguro oficial con youtube-nocookie.com.
 */

export const YOUTUBE_VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;

const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

export interface YouTubeValidationResult {
  valid: boolean;
  videoId: string;
  embedUrl: string | null;
  watchUrl: string | null;
  error?: string;
}

export function isValidYouTubeVideoId(videoId: string): boolean {
  return YOUTUBE_VIDEO_ID_REGEX.test(videoId);
}

export function buildYouTubeEmbedUrl(videoId: string): string | null {
  if (!isValidYouTubeVideoId(videoId)) return null;
  return `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&modestbranding=1`;
}

export function buildYouTubeWatchUrl(videoId: string): string | null {
  if (!isValidYouTubeVideoId(videoId)) return null;
  return `https://www.youtube.com/watch?v=${videoId}`;
}

export function parseYouTubeUrl(rawInput: string): YouTubeValidationResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { valid: true, videoId: '', embedUrl: null, watchUrl: null };
  }

  // Bloqueo explícito de etiquetas HTML, iframes o inyecciones de código
  if (/[<>'"`]/.test(trimmed) || /iframe|script|javascript:|data:/i.test(trimmed)) {
    return {
      valid: false,
      videoId: '',
      embedUrl: null,
      watchUrl: null,
      error:
        'No pegues código HTML ni etiquetas <iframe>. Introduce únicamente el enlace directo del vídeo de YouTube.',
    };
  }

  // Normalizar si el usuario omitió https:// (ej. youtu.be/abc12345678)
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return {
      valid: false,
      videoId: '',
      embedUrl: null,
      watchUrl: null,
      error: 'El enlace introducido no tiene un formato de URL válido.',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      valid: false,
      videoId: '',
      embedUrl: null,
      watchUrl: null,
      error: 'Solo se admiten enlaces web seguros (https://) de YouTube.',
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
    return {
      valid: false,
      videoId: '',
      embedUrl: null,
      watchUrl: null,
      error:
        'Solo se permiten enlaces oficiales de YouTube (youtube.com, youtu.be o youtube.com/shorts).',
    };
  }

  const pathSegments = parsed.pathname.split('/').filter(Boolean);
  let candidateId = '';

  if (host === 'youtu.be' || host === 'www.youtu.be') {
    candidateId = pathSegments[0] || '';
  } else if (pathSegments[0] === 'watch') {
    candidateId = parsed.searchParams.get('v') || '';
  } else if (
    pathSegments[0] === 'shorts' ||
    pathSegments[0] === 'embed' ||
    pathSegments[0] === 'live'
  ) {
    candidateId = pathSegments[1] || '';
  } else if (parsed.searchParams.get('v')) {
    candidateId = parsed.searchParams.get('v') || '';
  }

  if (!isValidYouTubeVideoId(candidateId)) {
    return {
      valid: false,
      videoId: '',
      embedUrl: null,
      watchUrl: null,
      error:
        'No se ha podido identificar un vídeo válido de YouTube en ese enlace. Usa un enlace de vídeo individual (watch, youtu.be, shorts o embed).',
    };
  }

  return {
    valid: true,
    videoId: candidateId,
    embedUrl: buildYouTubeEmbedUrl(candidateId),
    watchUrl: buildYouTubeWatchUrl(candidateId),
  };
}
