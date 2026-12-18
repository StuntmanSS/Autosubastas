import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Lock, Trash2, Upload } from 'lucide-react';
import { VehicleImage } from '../components/VehicleImage';
import { useAuth } from '../context/AuthContext';
import { buildAuctionShareUrl, CATEGORY_LABELS, generateSafeId } from '../lib/format';
import { submitVehicleAuction } from '../services/auctionService';
import {
  deleteUploadedVehiclePhoto,
  getActiveMediaProvider,
  getMaxPhotosForActiveProvider,
  uploadVehiclePhoto,
  type UploadedVehiclePhoto,
} from '../services/mediaService';
import { VALIDATION_LIMITS, type VehicleCategory } from '../types/models';

const CATEGORIES = Object.keys(CATEGORY_LABELS) as VehicleCategory[];

export const PublishPage: React.FC = () => {
  const { authReady, firebaseUser, userAccount, isAdmin, settings, openAuthModal } = useAuth();

  const [title, setTitle] = useState('');
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [year, setYear] = useState(String(new Date().getFullYear() - 5));
  const [mileageKm, setMileageKm] = useState('65000');
  const [category, setCategory] = useState<VehicleCategory>('clasico');
  const [fuel, setFuel] = useState('Gasolina');
  const [transmission, setTransmission] = useState('Manual 5 vel.');
  const [powerHp, setPowerHp] = useState('200');
  const [exteriorColor, setExteriorColor] = useState('');
  const [location, setLocation] = useState('');
  const [province, setProvince] = useState('');
  const [description, setDescription] = useState('');
  const [highlightsText, setHighlightsText] = useState('');

  const [startingPrice, setStartingPrice] = useState('15000');
  const [minIncrement, setMinIncrement] = useState(String(settings.minBidIncrementEur || 250));
  const [durationDays, setDurationDays] = useState(String(settings.defaultAuctionDurationDays || 7));
  const [hasReserve, setHasReserve] = useState(false);
  const [reservePrice, setReservePrice] = useState('');

  const [vin, setVin] = useState('');
  const [registrationPlate, setRegistrationPlate] = useState('');
  const [sellerPhone, setSellerPhone] = useState(userAccount?.phone || '');
  const [publishDirect, setPublishDirect] = useState(false);

  const [draftAuctionId] = useState(() => generateSafeId('lot'));
  const [uploadedPhotos, setUploadedPhotos] = useState<UploadedVehiclePhoto[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const activeMediaProvider = getActiveMediaProvider();
  const maxPhotos = getMaxPhotosForActiveProvider();
  const [createdResult, setCreatedResult] = useState<{
    auctionId: string;
    slug: string;
    status: 'pending_review' | 'active';
  } | null>(null);

  if (!authReady) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-14">
        <div className="h-48 rounded-xl bg-white border border-[#E4E6E8] animate-pulse" />
      </main>
    );
  }

  if (!firebaseUser || !userAccount) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16">
        <div className="rounded-xl bg-white border border-[#E4E6E8] p-8 sm:p-10 text-center">
          <h1 className="font-display text-3xl font-semibold text-[#111315]">
            Publica tu vehículo en AutoSubastas
          </h1>
          <p className="mt-3 text-sm sm:text-base text-[#555D66] leading-relaxed">
            Para publicar un vehículo y establecer las condiciones de tu subasta necesitas iniciar
            sesión con una cuenta verificada. Es completamente gratuito durante el lanzamiento.
          </p>
          <button
            type="button"
            onClick={() => openAuthModal('Inicia sesión para publicar tu vehículo en subasta.')}
            className="mt-6 rounded-lg bg-[#B91C1C] px-6 py-3 text-sm font-semibold text-white hover:bg-[#991B1B] transition-colors min-h-[44px]"
          >
            Acceder para publicar
          </button>
        </div>
      </main>
    );
  }

  if (userAccount.status === 'suspended') {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16">
        <div className="rounded-xl bg-white border border-[#FECACA] p-8">
          <h1 className="font-display text-2xl font-semibold text-[#991B1B]">
            Cuenta temporalmente suspendida
          </h1>
          <p className="mt-2 text-sm text-[#555D66]">
            Tu cuenta no puede publicar vehículos en este momento.
            {userAccount.suspendedReason ? ` Motivo: ${userAccount.suspendedReason}` : ''}
          </p>
        </div>
      </main>
    );
  }

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setError(null);
    setUploadingPhoto(true);
    setUploadProgress(0);

    try {
      const remaining = maxPhotos - uploadedPhotos.length;
      const toProcess = Array.from(files).slice(0, remaining);
      for (let i = 0; i < toProcess.length; i++) {
        const file = toProcess[i];
        const uploaded = await uploadVehiclePhoto(file, firebaseUser.uid, draftAuctionId, (pct) => {
          const overall = Math.round(((i + pct / 100) / toProcess.length) * 100);
          setUploadProgress(overall);
        });
        setUploadedPhotos((prev) => [...prev, uploaded]);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudieron guardar las fotografías seleccionadas.'
      );
    } finally {
      setUploadingPhoto(false);
      setUploadProgress(0);
      e.target.value = '';
    }
  };

  const handleRemovePhoto = async (index: number) => {
    const target = uploadedPhotos[index];
    setUploadedPhotos((prev) => prev.filter((_, i) => i !== index));
    if (target) {
      await deleteUploadedVehiclePhoto(target);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (uploadedPhotos.length === 0) {
      setError('Sube al menos una fotografía real antes de publicar el vehículo.');
      return;
    }
    if (description.trim().length < VALIDATION_LIMITS.DESCRIPTION_MIN) {
      setError('La descripción debe tener al menos 20 caracteres detallando el estado del vehículo.');
      return;
    }

    const startNum = Number(startingPrice);
    const incNum = Number(minIncrement);
    const resNum = hasReserve ? Number(reservePrice) : 0;

    if (!Number.isFinite(startNum) || startNum < VALIDATION_LIMITS.STARTING_PRICE_MIN) {
      setError(`El precio de salida mínimo es ${VALIDATION_LIMITS.STARTING_PRICE_MIN} €.`);
      return;
    }
    if (hasReserve && (!Number.isFinite(resNum) || resNum < startNum)) {
      setError('El precio de reserva debe ser igual o superior al precio de salida.');
      return;
    }

    setSubmitting(true);
    try {
      const highlights = highlightsText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);

      const res = await submitVehicleAuction(
        {
          auctionId: draftAuctionId,
          title: title.trim() || `${year} ${make} ${model}`,
          make,
          model,
          year: Number(year),
          mileageKm: Number(mileageKm),
          category,
          fuel,
          transmission,
          powerHp: Number(powerHp),
          exteriorColor: exteriorColor.trim() || 'No especificado',
          location,
          province,
          description,
          highlights,
          galleryImages: uploadedPhotos.map((p) => p.url),
          startingPrice: startNum,
          minIncrement: incNum,
          durationDays: Number(durationDays),
          hasReserve,
          reservePrice: resNum,
          vin,
          registrationPlate,
          sellerPhone,
          publishImmediatelyAsAdmin: isAdmin && publishDirect,
        },
        firebaseUser,
        userAccount,
        isAdmin,
        settings
      );

      setCreatedResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el vehículo.');
    } finally {
      setSubmitting(false);
    }
  };

  if (createdResult) {
    const shareUrl = buildAuctionShareUrl(createdResult.slug);
    return (
      <main className="mx-auto max-w-2xl px-4 py-14">
        <div className="rounded-xl bg-white border border-[#E4E6E8] p-8 space-y-5">
          <div className="flex items-center gap-3 text-[#166534]">
            <CheckCircle2 className="h-6 w-6 shrink-0" aria-hidden="true" />
            <h1 className="font-display text-2xl font-semibold text-[#111315]">
              {createdResult.status === 'active'
                ? 'Vehículo publicado en directo'
                : 'Vehículo enviado para revisión'}
            </h1>
          </div>

          <p className="text-sm text-[#555D66] leading-relaxed">
            {createdResult.status === 'active'
              ? 'Tu subasta ya está visible en el catálogo y lista para recibir pujas y compartirse.'
              : 'Hemos guardado tu anuncio y sus datos privados de forma segura. En cuanto la administración lo apruebe aparecerá en directo y recibirás una notificación en Mi cuenta.'}
          </p>

          <div className="rounded-lg bg-[#F8F8F6] border border-[#E4E6E8] p-4">
            <span className="block text-xs text-[#6B7280]">Enlace individual del anuncio</span>
            <p className="mt-1 font-mono text-xs text-[#111315] break-all">{shareUrl}</p>
          </div>

          <div className="flex flex-wrap gap-3 pt-2">
            <Link
              to={`/subasta/${createdResult.slug}`}
              className="rounded-lg bg-[#111315] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#272B30] transition-colors"
            >
              Ver ficha del vehículo
            </Link>
            <Link
              to="/mi-cuenta"
              className="rounded-lg border border-[#D4D7DC] px-5 py-2.5 text-sm font-medium text-[#111315] hover:bg-[#F8F8F6] transition-colors"
            >
              Ir a Mis anuncios
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
      <div className="max-w-2xl">
        <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#111315]">
          Publicar vehículo a subasta
        </h1>
        <p className="mt-2 text-sm sm:text-base text-[#555D66]">
          Completa los datos técnicos, sube fotografías claras y define las condiciones de cierre.
          {settings.commissionsEnabled
            ? ` Comisión vendedor: ${settings.sellerCommissionEur} €.`
            : ' Publicación gratuita (0 € de comisión).'}
        </p>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="mt-8 space-y-8">
        {/* Bloque 1: Datos principales del vehículo */}
        <section className="rounded-xl bg-white border border-[#E4E6E8] p-6 space-y-5">
          <h2 className="font-display text-xl font-semibold text-[#111315]">
            1. Datos del vehículo
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#111315] mb-1.5">
                Título del anuncio *
              </label>
              <input
                type="text"
                required
                minLength={VALIDATION_LIMITS.TITLE_MIN}
                maxLength={VALIDATION_LIMITS.TITLE_MAX}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ej. 1991 Porsche 964 Carrera 2 Manual — Historial completo"
                className="w-full rounded-lg border border-[#D4D7DC] px-3.5 py-2.5 text-sm min-h-[44px]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#111315] mb-1.5">Marca *</label>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.MAKE_MAX}
                value={make}
                onChange={(e) => setMake(e.target.value)}
                placeholder="Porsche, BMW, Alfa Romeo..."
                className="w-full rounded-lg border border-[#D4D7DC] px-3.5 py-2.5 text-sm min-h-[44px]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#111315] mb-1.5">Modelo *</label>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.MODEL_MAX}
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="911 Carrera, M3 E46, Giulia..."
                className="w-full rounded-lg border border-[#D4D7DC] px-3.5 py-2.5 text-sm min-h-[44px]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#111315] mb-1.5">Categoría *</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as VehicleCategory)}
                className="w-full rounded-lg border border-[#D4D7DC] bg-white px-3.5 py-2.5 text-sm min-h-[44px]"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#111315] mb-1.5">Año *</label>
              <input
                type="number"
                required
                min={VALIDATION_LIMITS.YEAR_MIN}
                max={VALIDATION_LIMITS.YEAR_MAX}
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className="w-full rounded-lg border border-[#D4D7DC] px-3.5 py-2.5 font-mono text-sm min-h-[44px]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#111315] mb-1.5">
                Kilometraje (km) *
              </label>
              <input
                type="number"
                required
                min={0}
                max={2500000}
                value={mileageKm}
                onChange={(e) => setMileageKm(e.target.value)}
                className="w-full rounded-lg border border-[#D4D7DC] px-3.5 py-2.5 font-mono text-sm min-h-[44px]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#111315] mb-1.5">
                Potencia (CV) *
              </label>
              <input
                type="number"
                required
                min={1}
                max={3000}
                value={powerHp}
                onChange={(e) => setPowerHp(e.target.value)}
                className="w-full rounded-lg border border-[#D4D7DC] px-3.5 py-2.5 font-mono text-sm min-h-[44px]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#111315] mb-1.5">
                Combustible *
              </label>
              <select
                value={fuel}
                onChange={(e) => setFuel(e.target.value)}
                className="w-full rounded-lg border border-[#D4D7DC] bg-white px-3.5 py-2.5 text-sm min-h-[44px]"
              >
                <option value="Gasolina">Gasolina</option>
                <option value="Diésel">Diésel</option>
                <option value="Híbrido">Híbrido</option>
                <option value="Eléctrico">Eléctrico</option>
                <option value="GLP / Otros">GLP / Otros</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#111315] mb-1.5">
                Transmisión *
              </label>
              <input
                type="text"
                required
                maxLength={40}
                value={transmission}
                onChange={(e) => setTransmission(e.target.value)}
                placeholder="Manual 6 vel., Automático PDK..."
                className="w-full rounded-lg border border-[#D4D7DC] px-3.5 py-2.5 text-sm min-h-[44px]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#111315] mb-1.5">
                Color exterior *
              </label>
              <input
                type="text"
                required
                maxLength={40}
                value={exteriorColor}
                onChange={(e) => setExteriorColor(e.target.value)}
                placeholder="Plata Metalizado, Rojo Corsa..."
                className="w-full rounded-lg border border-[#D4D7DC] px-3.5 py-2.5 text-sm min-h-[44px]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#111315] mb-1.5">Localidad *</label>
              <input
                type="text"
                required
                maxLength={80}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Madrid, Barcelona, Valencia..."
                className="w-full rounded-lg border border-[#D4D7DC] px-3.5 py-2.5 text-sm min-h-[44px]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#111315] mb-1.5">Provincia *</label>
              <input
                type="text"
                required
                maxLength={60}
                value={province}
                onChange={(e) => setProvince(e.target.value)}
                placeholder="Madrid, Vizcaya, Málaga..."
                className="w-full rounded-lg border border-[#D4D7DC] px-3.5 py-2.5 text-sm min-h-[44px]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#111315] mb-1.5">
              Descripción completa e historial *
            </label>
            <textarea
              required
              rows={5}
              minLength={VALIDATION_LIMITS.DESCRIPTION_MIN}
              maxLength={VALIDATION_LIMITS.DESCRIPTION_MAX}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Detalla estado mecánico y estético, historial de mantenimiento, facturas, ITV y cualquier defecto conocido."
              className="w-full rounded-lg border border-[#D4D7DC] px-3.5 py-2.5 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#111315] mb-1.5">
              Puntos destacados (uno por línea, máx. 12)
            </label>
            <textarea
              rows={3}
              value={highlightsText}
              onChange={(e) => setHighlightsText(e.target.value)}
              placeholder={"Libro de revisiones oficial sellado\nITV recién pasada sin defectos\nDos llaves y manuales originales"}
              className="w-full rounded-lg border border-[#D4D7DC] px-3.5 py-2.5 text-sm"
            />
          </div>
        </section>

        {/* Bloque 2: Fotografías en almacenamiento 100 % gratuito */}
        <section className="rounded-xl bg-white border border-[#E4E6E8] p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-semibold text-[#111315]">
                2. Fotografías del vehículo
              </h2>
              <p className="text-xs text-[#555D66] mt-0.5">
                {activeMediaProvider === 'cloudinary_free'
                  ? `Almacenamiento activo: Cloudinary gratuito (hasta ${maxPhotos} fotos en alta definición).`
                  : `Almacenamiento activo: compresión automática en Firestore gratuito (hasta ${maxPhotos} fotos optimizadas por anuncio, sin planes de pago).`}
              </p>
            </div>
            <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#111315] px-4 py-2.5 text-xs font-medium text-white hover:bg-[#272B30] transition-colors min-h-[40px] whitespace-nowrap">
              <Upload className="h-4 w-4" aria-hidden="true" />
              <span>
                {uploadingPhoto ? `Guardando (${uploadProgress}%)...` : 'Subir fotografías'}
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                disabled={uploadingPhoto || uploadedPhotos.length >= maxPhotos}
                onChange={(e) => void handlePhotoUpload(e)}
                className="sr-only"
              />
            </label>
          </div>

          {uploadingPhoto && (
            <div className="space-y-1.5">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#ECEEEB]">
                <div
                  className="h-full bg-[#B91C1C] transition-all duration-200"
                  style={{ width: `${Math.max(8, uploadProgress)}%` }}
                />
              </div>
              <p className="font-mono text-xs tabular-nums text-[#555D66]">
                Procesando y guardando fotografía: {uploadProgress} %
              </p>
            </div>
          )}

          {uploadedPhotos.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
              {uploadedPhotos.map((photo, idx) => (
                <div
                  key={photo.mediaId || `${photo.url}-${idx}`}
                  className="relative overflow-hidden rounded-lg border border-[#E4E6E8] aspect-[4/3] bg-[#ECEEEB]"
                >
                  <VehicleImage
                    src={photo.url}
                    alt={`Fotografía ${idx + 1}`}
                    className="h-full w-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => void handleRemovePhoto(idx)}
                    className="absolute top-2 right-2 rounded-md bg-black/70 p-1.5 text-white hover:bg-[#B91C1C]"
                    aria-label="Eliminar fotografía"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                  {idx === 0 && (
                    <span className="absolute bottom-2 left-2 rounded bg-black/70 px-2 py-0.5 text-[10px] font-medium text-white">
                      Portada
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Bloque 3: Condiciones de la subasta */}
        <section className="rounded-xl bg-white border border-[#E4E6E8] p-6 space-y-5">
          <h2 className="font-display text-xl font-semibold text-[#111315]">
            3. Condiciones de subasta
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#111315] mb-1.5">
                Precio de salida (€) *
              </label>
              <input
                type="number"
                required
                min={VALIDATION_LIMITS.STARTING_PRICE_MIN}
                max={VALIDATION_LIMITS.STARTING_PRICE_MAX}
                value={startingPrice}
                onChange={(e) => setStartingPrice(e.target.value)}
                className="w-full rounded-lg border border-[#D4D7DC] px-3.5 py-2.5 font-mono text-sm min-h-[44px]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#111315] mb-1.5">
                Incremento mínimo (€) *
              </label>
              <input
                type="number"
                required
                min={VALIDATION_LIMITS.MIN_INCREMENT_MIN}
                max={VALIDATION_LIMITS.MIN_INCREMENT_MAX}
                value={minIncrement}
                onChange={(e) => setMinIncrement(e.target.value)}
                className="w-full rounded-lg border border-[#D4D7DC] px-3.5 py-2.5 font-mono text-sm min-h-[44px]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#111315] mb-1.5">
                Duración (días) *
              </label>
              <select
                value={durationDays}
                onChange={(e) => setDurationDays(e.target.value)}
                className="w-full rounded-lg border border-[#D4D7DC] bg-white px-3.5 py-2.5 text-sm min-h-[44px]"
              >
                <option value="3">3 días</option>
                <option value="5">5 días</option>
                <option value="7">7 días (recomendado)</option>
                <option value="10">10 días</option>
                <option value="14">14 días</option>
              </select>
            </div>
          </div>

          <div className="pt-2 space-y-3">
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={hasReserve}
                onChange={(e) => setHasReserve(e.target.checked)}
                className="h-4 w-4 accent-[#B91C1C]"
              />
              <span className="text-sm font-medium text-[#111315]">
                Establecer precio de reserva confidencial
              </span>
            </label>

            {hasReserve && (
              <div className="max-w-xs">
                <label className="block text-xs font-medium text-[#111315] mb-1.5">
                  Precio mínimo confidencial (€) *
                </label>
                <input
                  type="number"
                  required={hasReserve}
                  min={Number(startingPrice) || 100}
                  value={reservePrice}
                  onChange={(e) => setReservePrice(e.target.value)}
                  placeholder="Solo visible para ti y administración"
                  className="w-full rounded-lg border border-[#D4D7DC] px-3.5 py-2.5 font-mono text-sm min-h-[44px]"
                />
              </div>
            )}
          </div>
        </section>

        {/* Bloque 4: Datos privados de verificación */}
        <section className="rounded-xl bg-white border border-[#E4E6E8] p-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#111315]">
            <Lock className="h-4 w-4 text-[#B91C1C]" aria-hidden="true" />
            <h2>4. Información privada de verificación</h2>
          </div>
          <p className="text-xs text-[#555D66]">
            Estos datos se almacenan en una colección privada aislada y nunca son visibles para
            visitantes ni pujadores. Solo tú y el administrador general tenéis acceso.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#111315] mb-1.5">
                Número de bastidor (VIN)
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.VIN_MAX}
                value={vin}
                onChange={(e) => setVin(e.target.value)}
                placeholder="Opcional"
                className="w-full rounded-lg border border-[#D4D7DC] px-3.5 py-2.5 font-mono text-sm min-h-[44px]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#111315] mb-1.5">Matrícula</label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.PLATE_MAX}
                value={registrationPlate}
                onChange={(e) => setRegistrationPlate(e.target.value)}
                placeholder="Ej. 1234-LBC"
                className="w-full rounded-lg border border-[#D4D7DC] px-3.5 py-2.5 font-mono text-sm min-h-[44px]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#111315] mb-1.5">
                Teléfono de contacto *
              </label>
              <input
                type="tel"
                required
                maxLength={VALIDATION_LIMITS.PHONE_MAX}
                value={sellerPhone}
                onChange={(e) => setSellerPhone(e.target.value)}
                placeholder="+34 600 000 000"
                className="w-full rounded-lg border border-[#D4D7DC] px-3.5 py-2.5 text-sm min-h-[44px]"
              />
            </div>
          </div>

          {isAdmin && (
            <label className="mt-2 flex items-center gap-3 pt-3 border-t border-[#ECEEEB] cursor-pointer">
              <input
                type="checkbox"
                checked={publishDirect}
                onChange={(e) => setPublishDirect(e.target.checked)}
                className="h-4 w-4 accent-[#B91C1C]"
              />
              <span className="text-xs font-medium text-[#111315]">
                Publicar directamente en estado Activo (privilegio de administrador)
              </span>
            </label>
          )}
        </section>

        {error && (
          <p className="rounded-lg bg-[#FEF2F2] border border-[#FECACA] px-4 py-3 text-sm text-[#991B1B]">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-4">
          <Link
            to="/"
            className="rounded-lg border border-[#D4D7DC] bg-white px-5 py-3 text-sm font-medium text-[#111315] hover:bg-[#F8F8F6] transition-colors"
          >
            Cancelar
          </Link>
          <button
            type="submit"
            disabled={submitting || uploadingPhoto}
            className="rounded-lg bg-[#B91C1C] px-7 py-3 text-sm font-semibold text-white hover:bg-[#991B1B] disabled:opacity-60 transition-colors min-h-[46px]"
          >
            {submitting ? 'Enviando anuncio...' : 'Enviar vehículo a subasta'}
          </button>
        </div>
      </form>
    </main>
  );
};
