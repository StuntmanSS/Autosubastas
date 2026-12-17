import { deleteDoc, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { generateSafeId } from '../lib/format';

const mediaCache = new Map<string, string>();
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const CLOUDINARY_CLOUD_NAME = (import.meta.env.VITE_CLOUDINARY_CLOUD_NAME || '').trim();
const CLOUDINARY_UPLOAD_PRESET = (import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET || '').trim();

export type FreeMediaProvider = 'cloudinary_free' | 'firestore_free';

export function getActiveMediaProvider(): FreeMediaProvider {
  return CLOUDINARY_CLOUD_NAME && CLOUDINARY_UPLOAD_PRESET
    ? 'cloudinary_free'
    : 'firestore_free';
}

export function getMaxPhotosForActiveProvider(): number {
  // En modo Firestore gratuito limitamos a 8 fotos comprimidas por anuncio para cuidar la cuota diaria.
  return getActiveMediaProvider() === 'cloudinary_free' ? 12 : 8;
}

export interface UploadedVehiclePhoto {
  url: string;
  mediaId?: string;
  provider: FreeMediaProvider;
}

/**
 * Comprime la fotografía en el navegador (máx. 1280 px, <= 340 KB) para
 * almacenarla en la colección /auctionMedia del plan gratuito de Firestore
 * sin sobrecargar el documento de subasta ni requerir facturación Blaze.
 */
async function compressImageToDataUrl(file: File, maxDimension = 1280, quality = 0.78): Promise<string> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('No se pudo leer el archivo de imagen seleccionado.'));
    };
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      let { width, height } = img;
      if (width > maxDimension || height > maxDimension) {
        const ratio = Math.min(maxDimension / width, maxDimension / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('No se pudo inicializar el compresor de imágenes en el navegador.'));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      let q = quality;
      let dataUrl = canvas.toDataURL('image/jpeg', q);
      while (dataUrl.length > 380000 && q > 0.35) {
        q -= 0.1;
        dataUrl = canvas.toDataURL('image/jpeg', q);
      }
      if (dataUrl.length > 440000) {
        reject(
          new Error(
            'La imagen supera el tamaño máximo permitido para el modo gratuito sin CDN externo. Prueba con otra foto más ligera.'
          )
        );
        return;
      }
      resolve(dataUrl);
    };
    img.src = objectUrl;
  });
}

/**
 * Subida real a Cloudinary Free Tier (sin tarjeta de crédito, 25 créditos/mes gratis)
 * mediante preset unsigned configurado por el propietario.
 */
async function uploadToCloudinaryFree(
  file: File,
  onProgress?: (percent: number) => void
): Promise<UploadedVehiclePhoto> {
  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(CLOUDINARY_CLOUD_NAME)}/image/upload`;
  const formData = new FormData();
  formData.append('file', file);
  formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);
  formData.append('folder', 'autosubastas/vehicles');

  return new Promise<UploadedVehiclePhoto>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', endpoint);

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && onProgress) {
        onProgress(Math.round((evt.loaded / evt.total) * 100));
      }
    };

    xhr.onerror = () => {
      reject(
        new Error(
          'No se pudo conectar con Cloudinary. Revisa VITE_CLOUDINARY_CLOUD_NAME y tu conexión a Internet.'
        )
      );
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText) as {
          secure_url?: string;
          error?: { message?: string };
        };
        if (xhr.status >= 200 && xhr.status < 300 && parsed.secure_url) {
          resolve({
            url: parsed.secure_url,
            provider: 'cloudinary_free',
          });
        } else {
          reject(
            new Error(
              `Cloudinary rechazó la subida (${xhr.status}): ${
                parsed.error?.message || 'verifica que el upload preset esté en modo Unsigned.'
              }`
            )
          );
        }
      } catch {
        reject(new Error(`Respuesta inesperada de Cloudinary (HTTP ${xhr.status}).`));
      }
    };

    xhr.send(formData);
  });
}

/**
 * Sube la fotografía del vehículo usando únicamente servicios 100 % gratuitos:
 * 1) Cloudinary Free Tier (si el propietario ha configurado sus variables gratuitas en .env).
 * 2) Firestore gratuito comprimido (/auctionMedia/{id}) sin tarjetas ni plan Blaze.
 * Nunca simula subidas.
 */
export async function uploadVehiclePhoto(
  file: File,
  ownerId: string,
  onProgress?: (percent: number) => void
): Promise<UploadedVehiclePhoto> {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    throw new Error('Solo se admiten fotografías en formato JPG, PNG o WebP.');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('Cada fotografía debe pesar como máximo 10 MB.');
  }

  if (getActiveMediaProvider() === 'cloudinary_free') {
    return uploadToCloudinaryFree(file, onProgress);
  }

  onProgress?.(25);
  const dataUrl = await compressImageToDataUrl(file);
  onProgress?.(65);

  const mediaId = generateSafeId('img');
  const path = `auctionMedia/${mediaId}`;
  try {
    await setDoc(doc(db, 'auctionMedia', mediaId), {
      id: mediaId,
      ownerId,
      dataUrl,
      mimeType: 'image/jpeg',
      createdAt: serverTimestamp(),
    });
    const refUrl = `media://${mediaId}`;
    mediaCache.set(refUrl, dataUrl);
    onProgress?.(100);
    return {
      url: refUrl,
      mediaId,
      provider: 'firestore_free',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteUploadedVehiclePhoto(photo: UploadedVehiclePhoto): Promise<void> {
  if (photo.provider === 'firestore_free' && photo.mediaId) {
    try {
      await deleteDoc(doc(db, 'auctionMedia', photo.mediaId));
      mediaCache.delete(photo.url);
    } catch (err) {
      console.warn('No se pudo borrar la foto en Firestore:', err);
    }
  }
}

export async function resolveMediaUrl(src: string): Promise<string> {
  if (!src) return '';
  if (!src.startsWith('media://')) return src;
  const cached = mediaCache.get(src);
  if (cached) return cached;

  const mediaId = src.replace('media://', '');
  if (!/^[a-zA-Z0-9_-]+$/.test(mediaId)) return '';
  try {
    const snap = await getDoc(doc(db, 'auctionMedia', mediaId));
    if (!snap.exists()) return '';
    const dataUrl = String(snap.data().dataUrl || '');
    if (dataUrl.startsWith('data:image/')) {
      mediaCache.set(src, dataUrl);
      return dataUrl;
    }
    return '';
  } catch {
    return '';
  }
}
