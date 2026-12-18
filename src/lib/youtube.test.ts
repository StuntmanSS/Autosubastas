import { describe, expect, it } from 'vitest';
import {
  buildYouTubeEmbedUrl,
  buildYouTubeWatchUrl,
  isValidYouTubeVideoId,
  parseYouTubeUrl,
} from './youtube';

describe('Validador de enlaces de YouTube (src/lib/youtube.ts)', () => {
  it('admite campo vacío como válido (vídeo opcional)', () => {
    const res = parseYouTubeUrl('   ');
    expect(res.valid).toBe(true);
    expect(res.videoId).toBe('');
    expect(res.embedUrl).toBeNull();
  });

  it('extrae correctamente IDs de youtube.com/watch?v=', () => {
    const res = parseYouTubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s');
    expect(res.valid).toBe(true);
    expect(res.videoId).toBe('dQw4w9WgXcQ');
    expect(res.embedUrl).toBe(
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1'
    );
    expect(res.watchUrl).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  });

  it('extrae correctamente IDs de youtu.be, shorts, embed y móvil', () => {
    expect(parseYouTubeUrl('https://youtu.be/abcDEF_12-3?si=xyz').videoId).toBe('abcDEF_12-3');
    expect(parseYouTubeUrl('https://www.youtube.com/shorts/abcDEF_12-3').videoId).toBe(
      'abcDEF_12-3'
    );
    expect(parseYouTubeUrl('https://www.youtube.com/embed/abcDEF_12-3').videoId).toBe(
      'abcDEF_12-3'
    );
    expect(parseYouTubeUrl('https://m.youtube.com/watch?v=abcDEF_12-3').videoId).toBe(
      'abcDEF_12-3'
    );
    expect(parseYouTubeUrl('youtu.be/abcDEF_12-3').videoId).toBe('abcDEF_12-3');
  });

  it('rechaza iframes, HTML y cargas XSS', () => {
    const iframePayload =
      '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" onload="alert(1)"></iframe>';
    const res = parseYouTubeUrl(iframePayload);
    expect(res.valid).toBe(false);
    expect(res.videoId).toBe('');
    expect(res.error).toContain('HTML');

    expect(parseYouTubeUrl('javascript:alert(1)').valid).toBe(false);
    expect(parseYouTubeUrl('<script>alert(1)</script>').valid).toBe(false);
  });

  it('rechaza dominios ajenos o engañosos', () => {
    expect(parseYouTubeUrl('https://vimeo.com/123456789').valid).toBe(false);
    expect(parseYouTubeUrl('https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ').valid).toBe(
      false
    );
    expect(parseYouTubeUrl('https://evil.example/https://youtu.be/dQw4w9WgXcQ').valid).toBe(false);
  });

  it('rechaza enlaces de canal o playlist sin ID de vídeo de 11 caracteres', () => {
    expect(parseYouTubeUrl('https://www.youtube.com/@AutoSubastas').valid).toBe(false);
    expect(parseYouTubeUrl('https://www.youtube.com/watch?v=corto').valid).toBe(false);
    expect(isValidYouTubeVideoId('dQw4w9WgXcQ')).toBe(true);
    expect(isValidYouTubeVideoId('dQw4w9WgXcQ_extra')).toBe(false);
    expect(buildYouTubeEmbedUrl('invalid!')).toBeNull();
    expect(buildYouTubeWatchUrl('invalid!')).toBeNull();
  });
});
