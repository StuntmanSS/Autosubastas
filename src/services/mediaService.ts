import { deleteDoc, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { generateSafeId } from '../lib/format';
import { VALIDATION_LIMITS } from '../types/models';

const mediaCache = new Map<string, string>();
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const SAFE_CLOUDINARY_PARAM = /^[a-zA-Z0-9_-]{2,64}$/;

/**
 * Servicio de fotografías de AutoSubastas compatible con Firebase Spark gratuito:
 * - Modo por defecto (100 % operativo sin servicios externos ni Firebase Storage):
 *   compresión en navegador + almacenamiento en Firestore (`/auctionMedia`).
 * - Modo opcional desactivado por defecto (`cloudinary_free`): sin dependencias npm
 *   adicionales (usa XMLHttpRequest estándar); solo se habilita si el despliegue define
 *   explícitamente `VITE_CLOUDINARY_CLOUD_NAME` y `VITE_CLOUDINARY_UPLOAD_PRESET`.
 */
const CLOUDINARY_CLOUD_NAME = (import.meta.env.VITE_CLOUDINARY_CLOUD_NAME || '').trim();
const CLOUDINARY_UPLOAD_PRESET = (import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET || '').trim();

export type FreeMediaProvider = 'cloudinary_free' | 'firestore_free';

export function getActiveMediaProvider(): FreeMediaProvider {
  return SAFE_CLOUDINARY_PARAM.test(CLOUDINARY_CLOUD_NAME) &&
    SAFE_CLOUDINARY_PARAM.test(CLOUDINARY_UPLOAD_PRESET)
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
  auctionId: string;
  provider: FreeMediaProvider;
}

/**
 * Verifica que el archivo realmente decodifica como una imagen válida antes de subirlo
 * (evita subir binarios camuflados con MIME falsificado tanto a Firestore como a Cloudinary).
 */
async function verifyDecodableImage(file: File): Promise<void> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('El archivo seleccionado no es una imagen válida o está dañado.'));
    };
    img.onload = () => {
      const validDims = img.naturalWidth >= 100 && img.naturalHeight >= 100;
      URL.revokeObjectURL(objectUrl);
      if (!validDims) {
        reject(new Error('La fotografía es demasiado pequeña (mínimo 100 × 100 píxeles).'));
        return;
      }
      resolve();
    };
    img.src = objectUrl;
  });
}

/**
 * Comprime la fotografía en el navegador (máx. 1280 px, <= 440 KB Base64) para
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
 * mediante preset unsigned endurecido en el panel de Cloudinary.
 *
 * IMPORTANTE (restricciones recomendadas en Cloudinary Dashboard para el preset unsigned):
 * - Allowed formats: jpg, jpeg, png, webp
 * - Max file size: 5 MB
 * - Asset folder fija: autosubastas/vehicles (disallow public_id/folder override)
 * - Overwrite: false | Unique filename: true
 * - Incoming transformation: c_limit,w_1920,h_1920,q_auto:good
 */
async function uploadToCloudinaryFree(
  file: File,
  auctionId: string,
  onProgress?: (percent: number) => void
): Promise<UploadedVehiclePhoto> {
  if (!SAFE_CLOUDINARY_PARAM.test(CLOUDINARY_CLOUD_NAME) || !SAFE_CLOUDINARY_PARAM.test(CLOUDINARY_UPLOAD_PRESET)) {
    throw new Error('Configuración de Cloudinary inválida. Revisa VITE_CLOUDINARY_CLOUD_NAME y VITE_CLOUDINARY_UPLOAD_PRESET.');
  }

  await verifyDecodableImage(file);

  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(CLOUDINARY_CLOUD_NAME)}/image/upload`;
  const expectedPrefix = `https://res.cloudinary.com/${CLOUDINARY_CLOUD_NAME}/image/upload/`;
  const formData = new FormData();
  formData.append('file', file);
  formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);
  // No enviamos public_id ni folder modificable si el preset ya fija la carpeta en el servidor de Cloudinary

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
          resource_type?: string;
          error?: { message?: string };
        };
        if (
          xhr.status >= 200 &&
          xhr.status < 300 &&
          parsed.secure_url &&
          parsed.resource_type === 'image' &&
          parsed.secure_url.startsWith(expectedPrefix)
        ) {
          resolve({
            url: parsed.secure_url,
            auctionId,
            provider: 'cloudinary_free',
          });
        } else {
          reject(
            new Error(
              `Cloudinary rechazó la subida (${xhr.status}): ${
                parsed.error?.message || 'verifica que el upload preset esté en modo Unsigned y permita imágenes.'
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
 * 2) Firestore gratuito comprimido (/auctionMedia/{id}) vinculado a auctionId para impedir
 *    lecturas públicas de fotos en borrador, pendientes o rechazadas.
 * Nunca simula subidas.
 */
export async function uploadVehiclePhoto(
  file: File,
  ownerId: string,
  auctionId: string,
  onProgress?: (percent: number) => void
): Promise<UploadedVehiclePhoto> {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    throw new Error('Solo se admiten fotografías en formato JPG, PNG o WebP.');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('Cada fotografía debe pesar como máximo 10 MB.');
  }
  if (!VALIDATION_LIMITS.ID_PATTERN.test(auctionId)) {
    throw new Error('Identificador de anuncio no válido para asociar fotografías.');
  }

  if (getActiveMediaProvider() === 'cloudinary_free') {
    return uploadToCloudinaryFree(file, auctionId, onProgress);
  }

  onProgress?.(20);
  await verifyDecodableImage(file);
  const dataUrl = await compressImageToDataUrl(file);
  onProgress?.(65);

  const mediaId = generateSafeId('img');
  const path = `auctionMedia/${mediaId}`;
  try {
    await setDoc(doc(db, 'auctionMedia', mediaId), {
      id: mediaId,
      ownerId,
      auctionId,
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
      auctionId,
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

/**
 * Clona una foto almacenada en /auctionMedia para vincularla a una nueva versión de anuncio
 * (por ejemplo, al crear la v2 de una subasta rechazada), preservando el aislamiento de privacidad
 * de la versión anterior y asegurando visibilidad pública cuando la nueva versión sea aprobada.
 */
export async function cloneMediaPhotoForNewAuction(
  srcUrl: string,
  ownerId: string,
  newAuctionId: string
): Promise<UploadedVehiclePhoto> {
  if (!srcUrl.startsWith('media://')) {
    return {
      url: srcUrl,
      auctionId: newAuctionId,
      provider: getActiveMediaProvider(),
    };
  }

  const dataUrl = await resolveMediaUrl(srcUrl);
  if (!dataUrl || !dataUrl.startsWith('data:image/')) {
    throw new Error('No se pudo recuperar una fotografía original del anuncio anterior.');
  }

  const mimeMatch = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,/);
  const mimeType = (mimeMatch?.[1] || 'image/jpeg') as 'image/jpeg' | 'image/png' | 'image/webp';
  const mediaId = generateSafeId('img');
  const path = `auctionMedia/${mediaId}`;

  try {
    await setDoc(doc(db, 'auctionMedia', mediaId), {
      id: mediaId,
      ownerId,
      auctionId: newAuctionId,
      dataUrl,
      mimeType,
      createdAt: serverTimestamp(),
    });
    const refUrl = `media://${mediaId}`;
    mediaCache.set(refUrl, dataUrl);
    return {
      url: refUrl,
      mediaId,
      auctionId: newAuctionId,
      provider: 'firestore_free',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

