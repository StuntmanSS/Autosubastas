import { assertNotLocalPreview, isLocalPreviewEnabled } from '../lib/previewMode';
import { previewResolveMediaUrl } from './localPreviewAdapter';

const SAFE_CLOUDINARY_PARAM = /^[a-zA-Z0-9_-]{2,64}$/;
const CLOUDINARY_CLOUD_NAME = (import.meta.env.VITE_CLOUDINARY_CLOUD_NAME || '').trim();
const CLOUDINARY_UPLOAD_PRESET = (import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET || '').trim();

export type FreeMediaProvider = 'cloudinary_free' | 'firestore_free';

export interface UploadedVehiclePhoto {
  url: string;
  mediaId?: string;
  auctionId: string;
  provider: FreeMediaProvider;
}

export function getActiveMediaProvider(): FreeMediaProvider {
  return SAFE_CLOUDINARY_PARAM.test(CLOUDINARY_CLOUD_NAME) &&
    SAFE_CLOUDINARY_PARAM.test(CLOUDINARY_UPLOAD_PRESET)
    ? 'cloudinary_free'
    : 'firestore_free';
}

export function getMaxPhotosForActiveProvider(): number {
  return getActiveMediaProvider() === 'cloudinary_free' ? 12 : 8;
}

type FirebaseMediaModule = typeof import('./firebaseMediaService');
let firebaseMediaPromise: Promise<FirebaseMediaModule> | null = null;

async function loadFirebaseMedia(): Promise<FirebaseMediaModule> {
  assertNotLocalPreview('acceso a medios en Firestore');
  if (!firebaseMediaPromise) {
    firebaseMediaPromise = import('./firebaseMediaService');
  }
  return firebaseMediaPromise;
}

export async function uploadVehiclePhoto(
  file: File,
  userId: string,
  auctionId: string,
  onProgress?: (pct: number) => void
): Promise<UploadedVehiclePhoto> {
  assertNotLocalPreview('subir fotografía de vehículo');
  const mod = await loadFirebaseMedia();
  return mod.uploadVehiclePhoto(file, userId, auctionId, onProgress);
}

export async function deleteUploadedVehiclePhoto(photo: UploadedVehiclePhoto): Promise<void> {
  assertNotLocalPreview('eliminar fotografía de vehículo');
  const mod = await loadFirebaseMedia();
  return mod.deleteUploadedVehiclePhoto(photo);
}

export async function resolveMediaUrl(src: string): Promise<string> {
  if (isLocalPreviewEnabled()) {
    return previewResolveMediaUrl(src);
  }
  if (!src || !src.startsWith('media://')) return src;
  const mod = await loadFirebaseMedia();
  return mod.resolveMediaUrl(src);
}

export async function cloneMediaPhotoForNewAuction(
  sourceUrl: string,
  ownerId: string,
  newAuctionId: string
): Promise<UploadedVehiclePhoto> {
  assertNotLocalPreview('clonar fotografía para nueva versión');
  const mod = await loadFirebaseMedia();
  return mod.cloneMediaPhotoForNewAuction(sourceUrl, ownerId, newAuctionId);
}
