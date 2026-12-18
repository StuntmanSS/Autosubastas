import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Lock,
  PlayCircle,
  Save,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import { VehicleConditionCompactLabels } from '../components/VehicleConditionBadges';
import { VehicleImage } from '../components/VehicleImage';
import { YouTubeEmbed } from '../components/YouTubeEmbed';
import { useAuth } from '../context/AuthContext';
import {
  CATEGORY_LABELS,
  DRIVABLE_STATUS_LABELS,
  ENGINE_START_LABELS,
  ITV_STATUS_FORM_LABELS,
  MECHANICAL_STATUS_LABELS,
  PICKUP_CONDITION_LABELS,
  buildAuctionShareUrl,
  formatCurrencyEur,
  formatKilometers,
  generateSafeId,
  getPickupConditionLabel,
  isValidPickupCondition,
} from '../lib/format';
import {
  LOCAL_PREVIEW_ACTION_DISABLED_MESSAGE,
  isLocalPreviewWriteBlockedError,
} from '../lib/previewMode';
import { PREVIEW_PUBLISH_DEMO_PHOTOS } from '../data/localPreviewData';
import { parseYouTubeUrl } from '../lib/youtube';
import {
  getAuctionForEditing,
  saveDraftAuction,
  submitVehicleAuction,
} from '../services/auctionService';
import {
  cloneMediaPhotoForNewAuction,
  deleteUploadedVehiclePhoto,
  getActiveMediaProvider,
  getMaxPhotosForActiveProvider,
  uploadVehiclePhoto,
  type UploadedVehiclePhoto,
} from '../services/mediaService';
import {
  SELLER_DECLARATION_TEXT,
  VALIDATION_LIMITS,
  type DrivableStatus,
  type EngineStartStatus,
  type ItvStatus,
  type MechanicalStatus,
  type PickupCondition,
  type VehicleCategory,
} from '../types/models';

const CATEGORIES = Object.keys(CATEGORY_LABELS) as VehicleCategory[];

const WIZARD_STEPS = [
  { num: 1, short: 'Datos', title: 'Datos del vehículo' },
  { num: 2, short: 'Estado', title: 'Estado y condiciones' },
  { num: 3, short: 'Fotos', title: 'Fotografías' },
  { num: 4, short: 'Vídeo', title: 'Vídeo opcional' },
  { num: 5, short: 'Subasta', title: 'Precio de reserva y condiciones' },
  { num: 6, short: 'Revisión', title: 'Revisión final y declaración' },
] as const;

export const PublishPage: React.FC = () => {
  const { authReady, firebaseUser, userAccount, isAdmin, isLocalPreview, settings, openAuthModal } =
    useAuth();
  const [searchParams] = useSearchParams();
  const draftParam = searchParams.get('draft') || '';
  const resubmitParam = searchParams.get('resubmit') || '';

  const [step, setStep] = useState<number>(1);
  const [loadingInitial, setLoadingInitial] = useState<boolean>(
    Boolean(draftParam || resubmitParam)
  );

  // Control de borrador / nueva versión de anuncio rechazado
  const [auctionId, setAuctionId] = useState<string>(() => generateSafeId('lot'));
  const [isExistingDraft, setIsExistingDraft] = useState<boolean>(false);
  const [version, setVersion] = useState<number>(1);
  const [previousVersionId, setPreviousVersionId] = useState<string>('');
  const [previousRejectReason, setPreviousRejectReason] = useState<string>('');

  // Paso 1: Datos del vehículo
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

  // Paso 2: Estado y condiciones del vehículo (obligatorios)
  const [itvStatus, setItvStatus] = useState<ItvStatus>('en_vigor');
  const [mechanicalStatus, setMechanicalStatus] = useState<MechanicalStatus>(
    'funciona_correctamente'
  );
  const [engineStartStatus, setEngineStartStatus] = useState<EngineStartStatus>('arranca');
  const [drivableStatus, setDrivableStatus] = useState<DrivableStatus>('se_desplaza');
  const [pickupCondition, setPickupCondition] = useState<PickupCondition | ''>('comprador');
  const [conditionNotes, setConditionNotes] = useState('');

  // Paso 3: Fotografías
  const [uploadedPhotos, setUploadedPhotos] = useState<UploadedVehiclePhoto[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);

  // Paso 4: Vídeo opcional de YouTube
  const [youtubeUrlInput, setYoutubeUrlInput] = useState('');
  const youtubeParsed = useMemo(() => parseYouTubeUrl(youtubeUrlInput), [youtubeUrlInput]);

  // Paso 5: Precio de reserva y condiciones de subasta + datos privados
  const [startingPrice, setStartingPrice] = useState('15000');
  const [minIncrement, setMinIncrement] = useState(String(settings.minBidIncrementEur || 250));
  const [durationDays, setDurationDays] = useState(
    String(settings.defaultAuctionDurationDays || 7)
  );
  const [hasReserve, setHasReserve] = useState(false);
  const [reservePrice, setReservePrice] = useState('');
  const [vin, setVin] = useState('');
  const [registrationPlate, setRegistrationPlate] = useState('');
  const [sellerPhone, setSellerPhone] = useState(userAccount?.phone || '');
  const [publishDirect, setPublishDirect] = useState(false);

  // Paso 6: Declaración obligatoria
  const [declarationAccepted, setDeclarationAccepted] = useState(false);

  // Estados de guardado y envío
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftSavedMsg, setDraftSavedMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdResult, setCreatedResult] = useState<{
    auctionId: string;
    slug: string;
    status: 'pending_review' | 'active';
  } | null>(null);

  const activeMediaProvider = getActiveMediaProvider();
  const maxPhotos = getMaxPhotosForActiveProvider();

  useEffect(() => {
    if (userAccount?.phone && !sellerPhone) {
      setSellerPhone(userAccount.phone);
    }
  }, [userAccount?.phone, sellerPhone]);

  // En modo previsualización (sin borrador ni reenvío), pre-cargar un vehículo ficticio completo
  // con fotografías locales para poder recorrer los 6 pasos sin errores ni escrituras reales.
  useEffect(() => {
    if (!isLocalPreview || draftParam || resubmitParam) return;
    setTitle((prev) => prev || '1997 BMW M3 E36 3.2 Coupé 6 vel. (Demostración)');
    setMake((prev) => prev || 'BMW');
    setModel((prev) => prev || 'M3 E36 3.2 Coupé');
    setYear('1997');
    setMileageKm('118400');
    setCategory('deportivo');
    setFuel('Gasolina');
    setTransmission('Manual 6 vel.');
    setPowerHp('321');
    setExteriorColor((prev) => prev || 'Azul Estoril metalizado');
    setLocation((prev) => prev || 'Valencia');
    setProvince((prev) => prev || 'Valencia');
    setDescription(
      (prev) =>
        prev ||
        'Unidad demostrativa ficticia para explorar el asistente de publicación de TURBO en modo previsualización local. Historial de mantenimiento sellado, interior en cuero gris, dos llaves originales y documentación al día.'
    );
    setHighlightsText(
      (prev) =>
        prev ||
        'Unidad de demostración ficticia (solo previsualización)\nLibro de revisiones y facturas recientes\nPintura original en Azul Estoril'
    );
    setItvStatus('en_vigor');
    setMechanicalStatus('funciona_correctamente');
    setEngineStartStatus('arranca');
    setDrivableStatus('se_desplaza');
    setPickupCondition('comprador');
    setConditionNotes(
      (prev) =>
        prev ||
        'Pequeño roce estético en el paragolpes delantero propio del uso. Sin avisos en cuadro ni fugas apreciables.'
    );
    setStartingPrice('24000');
    setMinIncrement('500');
    setHasReserve(true);
    setReservePrice('32000');
    setRegistrationPlate((prev) => prev || 'V-1997-DM');
    setSellerPhone((prev) => prev || '+34 600 123 456');
    setUploadedPhotos((prev) =>
      prev.length > 0
        ? prev
        : PREVIEW_PUBLISH_DEMO_PHOTOS.map((url, idx) => ({
            url,
            mediaId: `preview-demo-photo-${idx + 1}`,
            auctionId,
            provider: 'firestore_free',
          }))
    );
  }, [isLocalPreview, draftParam, resubmitParam, auctionId]);

  // Cargar borrador existente (?draft=) o generar nueva versión desde anuncio rechazado (?resubmit=)
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    if (!draftParam && !resubmitParam) {
      setLoadingInitial(false);
      return;
    }

    let cancelled = false;
    setLoadingInitial(true);
    setError(null);

    const sourceId = draftParam || resubmitParam;
    void getAuctionForEditing(sourceId)
      .then(async (loaded) => {
        if (cancelled) return;
        if (!loaded) {
          setError('No se pudo encontrar el anuncio solicitado.');
          setLoadingInitial(false);
          return;
        }
        const { auction: src, privateDetails: priv } = loaded;
        if (!isLocalPreview && src.sellerId !== firebaseUser.uid) {
          setError('Solo el vendedor propietario puede editar o reenviar este anuncio.');
          setLoadingInitial(false);
          return;
        }

        if (draftParam) {
          if (src.status !== 'draft') {
            setError(
              'Este anuncio ya fue enviado a revisión y se encuentra congelado. No se puede modificar.'
            );
            setLoadingInitial(false);
            return;
          }
          setAuctionId(src.id);
          setIsExistingDraft(true);
          setVersion(src.version || 1);
          setPreviousVersionId(src.previousVersionId || '');
          setUploadedPhotos(
            (src.galleryImages || []).map((url) => ({
              url,
              mediaId: url.startsWith('media://') ? url.replace('media://', '') : undefined,
              auctionId: src.id,
              provider: url.startsWith('media://') ? 'firestore_free' : activeMediaProvider,
            }))
          );
        } else if (resubmitParam) {
          if (src.status !== 'rejected') {
            setError('Solo los anuncios rechazados pueden generar una nueva versión corregida.');
            setLoadingInitial(false);
            return;
          }
          const newId = generateSafeId('lot');
          setAuctionId(newId);
          setIsExistingDraft(false);
          setVersion((src.version || 1) + 1);
          setPreviousVersionId(src.id);
          setPreviousRejectReason(src.cancelReason || '');

          if (isLocalPreview) {
            if (!cancelled) {
              setUploadedPhotos(
                (src.galleryImages || []).map((url, idx) => ({
                  url,
                  mediaId: `preview-resubmit-photo-${idx + 1}`,
                  auctionId: newId,
                  provider: 'firestore_free',
                }))
              );
            }
          } else {
            // Clonar fotos media:// al nuevo ID para mantener privacidad en la versión rechazada
            const cloned: UploadedVehiclePhoto[] = [];
            for (const url of src.galleryImages || []) {
              try {
                const photo = await cloneMediaPhotoForNewAuction(url, firebaseUser.uid, newId);
                cloned.push(photo);
              } catch {
                // Si alguna imagen antigua no se pudo recuperar, permitir subir nuevas
              }
            }
            if (!cancelled) setUploadedPhotos(cloned);
          }
        }

        setTitle(src.title || '');
        setMake(src.make || '');
        setModel(src.model || '');
        setYear(String(src.year || new Date().getFullYear() - 5));
        setMileageKm(String(src.mileageKm ?? 0));
        setCategory(src.category || 'clasico');
        setFuel(src.fuel || 'Gasolina');
        setTransmission(src.transmission || 'Manual 5 vel.');
        setPowerHp(String(src.powerHp || 150));
        setExteriorColor(src.exteriorColor || '');
        setLocation(src.location || '');
        setProvince(src.province || '');
        setDescription(src.description || '');
        setHighlightsText((src.highlights || []).join('\n'));
        setItvStatus(src.itvStatus || 'desconocido');
        setMechanicalStatus(src.mechanicalStatus || 'desconocido');
        setEngineStartStatus(src.engineStartStatus || 'no_comprobado');
        setDrivableStatus(src.drivableStatus || 'no_comprobado');
        setPickupCondition(isValidPickupCondition(src.pickupCondition) ? src.pickupCondition : '');
        setConditionNotes(src.conditionNotes || '');
        setYoutubeUrlInput(
          src.youtubeVideoId ? `https://www.youtube.com/watch?v=${src.youtubeVideoId}` : ''
        );
        setStartingPrice(String(src.startingPrice || 10000));
        setMinIncrement(String(src.minIncrement || settings.minBidIncrementEur || 250));
        setHasReserve(Boolean(src.hasReserve));
        if (priv) {
          setReservePrice(priv.reservePrice > 0 ? String(priv.reservePrice) : '');
          setVin(priv.vin || '');
          setRegistrationPlate(priv.registrationPlate || '');
          setSellerPhone(priv.sellerPhone || userAccount?.phone || '');
        }
        setLoadingInitial(false);
      })
      .catch(() => {
        if (!cancelled) {
          setError('No se pudo cargar el anuncio para edición.');
          setLoadingInitial(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, firebaseUser?.uid, draftParam, resubmitParam]);

  if (!authReady || loadingInitial) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-14">
        <div className="h-64 rounded-2xl bg-white border border-[#DCE3EC] animate-pulse" />
      </main>
    );
  }

  if (!firebaseUser || !userAccount) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16">
        <div className="rounded-2xl bg-white border border-[#DCE3EC] p-8 sm:p-10 text-center">
          <h1 className="font-display text-3xl font-semibold text-[#0F1E36]">
            Publica tu vehículo en AutoSubastas
          </h1>
          <p className="mt-3 text-sm sm:text-base text-[#475569] leading-relaxed">
            Para publicar un vehículo, guardar borradores y definir las condiciones de tu subasta
            necesitas iniciar sesión con una cuenta verificada.
          </p>
          <button
            type="button"
            onClick={() => openAuthModal('Inicia sesión para publicar tu vehículo en subasta.')}
            className="mt-6 rounded-lg bg-[#C2410C] px-6 py-3 text-sm font-semibold text-white hover:bg-[#9A3412] transition-colors min-h-[46px]"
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
        <div className="rounded-2xl bg-white border border-[#FECACA] p-8">
          <h1 className="font-display text-2xl font-semibold text-[#991B1B]">
            Cuenta temporalmente suspendida
          </h1>
          <p className="mt-2 text-sm text-[#475569]">
            Tu cuenta no puede publicar vehículos en este momento.
            {userAccount.suspendedReason ? ` Motivo: ${userAccount.suspendedReason}` : ''}
          </p>
        </div>
      </main>
    );
  }

  const buildPayload = () => {
    const highlights = highlightsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    const startNum = Number(startingPrice);
    const incNum = Number(minIncrement);
    const resNum = hasReserve ? Number(reservePrice) : 0;

    return {
      auctionId,
      isExistingDraft,
      title: title.trim() || `${year} ${make} ${model}`,
      make: make.trim(),
      model: model.trim(),
      year: Number(year),
      mileageKm: Number(mileageKm),
      category,
      fuel,
      transmission: transmission.trim(),
      powerHp: Number(powerHp),
      exteriorColor: exteriorColor.trim() || 'No especificado',
      location: location.trim(),
      province: province.trim(),
      description: description.trim(),
      highlights,
      galleryImages: uploadedPhotos.map((p) => p.url),
      youtubeVideoId: youtubeParsed.valid ? youtubeParsed.videoId : '',
      itvStatus,
      mechanicalStatus,
      engineStartStatus,
      drivableStatus,
      pickupCondition: pickupCondition as PickupCondition,
      conditionNotes: conditionNotes.trim(),
      sellerDeclarationAccepted: declarationAccepted,
      version,
      previousVersionId,
      startingPrice: startNum,
      minIncrement: incNum,
      durationDays: Number(durationDays),
      hasReserve,
      reservePrice: resNum,
      vin,
      registrationPlate,
      sellerPhone,
      publishImmediatelyAsAdmin: isAdmin && publishDirect,
    };
  };

  const validateStep = (targetStep: number): string | null => {
    if (targetStep === 1) {
      if (title.trim().length < VALIDATION_LIMITS.TITLE_MIN) {
        return 'El título del anuncio debe tener al menos 5 caracteres.';
      }
      if (make.trim().length < VALIDATION_LIMITS.MAKE_MIN || model.trim().length < 1) {
        return 'Indica la marca y el modelo del vehículo.';
      }
      const yr = Number(year);
      if (!Number.isFinite(yr) || yr < VALIDATION_LIMITS.YEAR_MIN || yr > VALIDATION_LIMITS.YEAR_MAX) {
        return `El año debe estar entre ${VALIDATION_LIMITS.YEAR_MIN} y ${VALIDATION_LIMITS.YEAR_MAX}.`;
      }
      if (!location.trim() || !province.trim() || !exteriorColor.trim() || !transmission.trim()) {
        return 'Completa color exterior, transmisión, localidad y provincia.';
      }
      if (description.trim().length < VALIDATION_LIMITS.DESCRIPTION_MIN) {
        return 'La descripción debe tener al menos 20 caracteres detallando el historial del vehículo.';
      }
    }
    if (targetStep === 2) {
      if (!itvStatus || !mechanicalStatus || !engineStartStatus || !drivableStatus || !pickupCondition) {
        return 'Completa todas las selecciones obligatorias de estado mecánico, ITV y recogida.';
      }
    }
    if (targetStep === 3) {
      if (!isLocalPreview && uploadedPhotos.length === 0) {
        return 'Sube al menos una fotografía real del vehículo antes de continuar.';
      }
    }
    if (targetStep === 4) {
      if (youtubeUrlInput.trim() && !youtubeParsed.valid) {
        return youtubeParsed.error || 'El enlace de YouTube no es válido.';
      }
    }
    if (targetStep === 5) {
      const startNum = Number(startingPrice);
      const incNum = Number(minIncrement);
      const resNum = hasReserve ? Number(reservePrice) : 0;
      if (!Number.isFinite(startNum) || startNum < VALIDATION_LIMITS.STARTING_PRICE_MIN) {
        return `El precio de salida mínimo es ${VALIDATION_LIMITS.STARTING_PRICE_MIN} €.` ;
      }
      if (
        !Number.isFinite(incNum) ||
        incNum < VALIDATION_LIMITS.MIN_INCREMENT_MIN ||
        incNum > VALIDATION_LIMITS.MIN_INCREMENT_MAX
      ) {
        return `El incremento mínimo debe estar entre ${VALIDATION_LIMITS.MIN_INCREMENT_MIN} € y ${VALIDATION_LIMITS.MIN_INCREMENT_MAX} €.` ;
      }
      if (hasReserve && (!Number.isFinite(resNum) || resNum < startNum)) {
        return 'El precio de reserva confidencial debe ser igual o superior al precio de salida.';
      }
      if (!sellerPhone.trim()) {
        return 'Indica un teléfono privado de contacto para la verificación del anuncio.';
      }
    }
    if (targetStep === 6) {
      if (!declarationAccepted) {
        return 'Debes aceptar la declaración obligatoria del vendedor antes de enviar el anuncio a revisión.';
      }
    }
    return null;
  };

  const handleNextStep = () => {
    setError(null);
    setDraftSavedMsg(null);
    if (!isLocalPreview) {
      const err = validateStep(step);
      if (err) {
        setError(err);
        return;
      }
    }
    setStep((s) => Math.min(6, s + 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePrevStep = () => {
    setError(null);
    setDraftSavedMsg(null);
    setStep((s) => Math.max(1, s - 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    if (isLocalPreview) {
      e.target.value = '';
      return;
    }
    setError(null);
    setUploadingPhoto(true);
    setUploadProgress(0);

    try {
      const remaining = maxPhotos - uploadedPhotos.length;
      const toProcess = Array.from(files).slice(0, remaining);
      for (let i = 0; i < toProcess.length; i++) {
        const file = toProcess[i];
        const uploaded = await uploadVehiclePhoto(file, firebaseUser.uid, auctionId, (pct) => {
          const overall = Math.round(((i + pct / 100) / toProcess.length) * 100);
          setUploadProgress(overall);
        });
        setUploadedPhotos((prev) => [...prev, uploaded]);
      }
    } catch (err) {
      if (isLocalPreviewWriteBlockedError(err)) {
        return;
      }
      console.error('Error al subir fotografías:', err);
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
    if (isLocalPreview) {
      return;
    }
    const target = uploadedPhotos[index];
    setUploadedPhotos((prev) => prev.filter((_, i) => i !== index));
    if (target) {
      try {
        await deleteUploadedVehiclePhoto(target);
      } catch (err) {
        if (!isLocalPreviewWriteBlockedError(err)) {
          console.error('Error al eliminar fotografía:', err);
        }
      }
    }
  };

  const handleSaveDraft = async () => {
    setError(null);
    setDraftSavedMsg(null);
    if (isLocalPreview) {
      return;
    }
    for (const s of [1, 2, 3, 4, 5]) {
      const err = validateStep(s);
      if (err) {
        setError(`Completa el paso ${s} antes de guardar el borrador: ${err}`);
        setStep(s);
        return;
      }
    }
    setSavingDraft(true);
    try {
      const saved = await saveDraftAuction(buildPayload(), firebaseUser, userAccount);
      setAuctionId(saved.auctionId);
      setIsExistingDraft(true);
      setDraftSavedMsg(
        'Borrador guardado correctamente en tu cuenta. Podrás seguir editándolo hasta que lo envíes a revisión.'
      );
    } catch (err) {
      if (isLocalPreviewWriteBlockedError(err)) {
        return;
      }
      console.error('Error al guardar borrador:', err);
      setError(err instanceof Error ? err.message : 'No se pudo guardar el borrador.');
    } finally {
      setSavingDraft(false);
    }
  };

  const handleFinalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setDraftSavedMsg(null);

    if (isLocalPreview) {
      return;
    }

    for (const s of [1, 2, 3, 4, 5, 6]) {
      const err = validateStep(s);
      if (err) {
        setError(err);
        setStep(s);
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = await submitVehicleAuction(
        buildPayload(),
        firebaseUser,
        userAccount,
        isAdmin,
        settings
      );
      setCreatedResult(res);
    } catch (err) {
      if (isLocalPreviewWriteBlockedError(err)) {
        return;
      }
      console.error('Error al enviar vehículo:', err);
      setError(err instanceof Error ? err.message : 'No se pudo enviar el vehículo.');
    } finally {
      setSubmitting(false);
    }
  };

  if (createdResult) {
    const shareUrl = buildAuctionShareUrl(createdResult.slug);
    return (
      <main className="mx-auto max-w-2xl px-4 py-14">
        <div className="rounded-2xl bg-white border border-[#DCE3EC] p-8 space-y-5">
          <div className="flex items-center gap-3 text-[#166534]">
            <CheckCircle2 className="h-6 w-6 shrink-0" aria-hidden="true" />
            <h1 className="font-display text-2xl font-semibold text-[#0F1E36]">
              {createdResult.status === 'active'
                ? 'Vehículo publicado en directo'
                : 'Vehículo enviado y congelado para revisión'}
            </h1>
          </div>

          <p className="text-sm text-[#475569] leading-relaxed">
            {createdResult.status === 'active'
              ? 'Tu subasta ya está visible en el catálogo, protegida por su instantánea inmutable de aprobación y lista para recibir pujas.'
              : 'Tu anuncio, declaración de veracidad, fotografías y condiciones han quedado congelados para moderación. Si se aprueba, pasará a directo con su instantánea inmutable.'}
          </p>

          <div className="rounded-xl bg-[#F4F6F9] border border-[#DCE3EC] p-4">
            <span className="block text-xs font-medium text-[#64748B]">
              Enlace individual del anuncio (v{version})
            </span>
            <p className="mt-1 font-mono text-xs text-[#0F1E36] break-all">{shareUrl}</p>
          </div>

          <div className="flex flex-wrap gap-3 pt-2">
            <Link
              to={`/subasta/${createdResult.slug}`}
              className="rounded-lg bg-[#0F1E36] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1A2F50] transition-colors min-h-[44px] inline-flex items-center"
            >
              Ver ficha del vehículo
            </Link>
            <Link
              to="/mi-cuenta"
              className="rounded-lg border border-[#DCE3EC] px-5 py-2.5 text-sm font-semibold text-[#0F1E36] hover:bg-[#F4F6F9] transition-colors min-h-[44px] inline-flex items-center"
            >
              Ir a Mis anuncios
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-6">
      {/* Cabecera */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <span className="text-xs font-semibold uppercase tracking-wider text-[#C2410C]">
            {previousVersionId
              ? `Nueva versión corregida (v${version})`
              : isExistingDraft
                ? 'Editando borrador guardado'
                : 'Publicación guiada en 6 pasos'}
          </span>
          <h1 className="mt-1 font-display text-3xl sm:text-4xl font-semibold text-[#0F1E36]">
            Publicar vehículo a subasta
          </h1>
          <p className="mt-1.5 text-sm text-[#475569]">
            {settings.commissionsEnabled
              ? `Comisión vendedor: ${settings.sellerCommissionEur} €.`
              : 'Publicación gratuita (0 € de comisión).'}{' '}
            Mientras sea borrador podrás editar libremente; al enviarlo a revisión quedará congelado.
          </p>
        </div>
      </div>

      {isLocalPreview && (
        <div className="rounded-xl bg-[#F8FAFC] border border-[#DCE3EC] p-4 text-xs text-[#334155]">
          <strong className="text-[#0F1E36]">Asistente en modo previsualización:</strong> puedes
          recorrer libremente los 6 pasos y probar sus campos con un vehículo ficticio de
          demostración. La subida de fotografías, el guardado de borradores y el envío a revisión
          permanecen deshabilitados sin conexión a Firebase.
        </div>
      )}

      {previousRejectReason && (
        <div className="rounded-xl bg-[#FFFBEB] border border-[#FDE68A] p-4 text-xs text-[#92400E] flex items-start gap-2.5">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="font-semibold">
              Estás creando la versión {version} a partir de un anuncio rechazado
            </p>
            <p className="mt-0.5">
              Motivo del rechazo anterior: <strong>{previousRejectReason}</strong>. La versión
              anterior permanece archivada en tu historial.
            </p>
          </div>
        </div>
      )}

      {/* Indicador de progreso de 6 pasos */}
      <nav aria-label="Progreso de publicación" className="rounded-2xl bg-white border border-[#DCE3EC] p-4">
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
          {WIZARD_STEPS.map((s) => {
            const active = s.num === step;
            const completed = s.num < step;
            const canJump = isLocalPreview || s.num <= step;
            return (
              <button
                key={s.num}
                type="button"
                onClick={() => {
                  if (canJump) {
                    setError(null);
                    setStep(s.num);
                  }
                }}
                disabled={!canJump}
                className={`rounded-lg px-2.5 py-2 text-left transition-colors min-h-[48px] ${
                  active
                    ? 'bg-[#0F1E36] text-white'
                    : completed || isLocalPreview
                      ? 'bg-[#EDF1F7] text-[#0F1E36] hover:bg-[#DCE3EC]'
                      : 'bg-[#F4F6F9] text-[#94A3B8] cursor-not-allowed'
                }`}
              >
                <span className="block font-mono text-[10px] font-semibold opacity-80">
                  Paso {s.num}/6
                </span>
                <span className="block text-xs font-semibold truncate">{s.short}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <form onSubmit={(e) => void handleFinalSubmit(e)} className="space-y-6">
        {/* PASO 1: DATOS DEL VEHÍCULO */}
        {step === 1 && (
          <section className="rounded-2xl bg-white border border-[#DCE3EC] p-6 sm:p-7 space-y-5">
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#0F1E36]">
                1. Datos del vehículo
              </h2>
              <p className="mt-1 text-xs text-[#64748B]">
                Introduce la identificación básica, datos técnicos y descripción detallada.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#0F1E36] mb-1.5">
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
                  className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F1E36] mb-1.5">Marca *</label>
                <input
                  type="text"
                  required
                  maxLength={VALIDATION_LIMITS.MAKE_MAX}
                  value={make}
                  onChange={(e) => setMake(e.target.value)}
                  placeholder="Porsche, BMW, Alfa Romeo..."
                  className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F1E36] mb-1.5">
                  Modelo *
                </label>
                <input
                  type="text"
                  required
                  maxLength={VALIDATION_LIMITS.MODEL_MAX}
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder="911 Carrera, M3 E46, Giulia..."
                  className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F1E36] mb-1.5">
                  Categoría *
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as VehicleCategory)}
                  className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-sm min-h-[44px]"
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F1E36] mb-1.5">Año *</label>
                <input
                  type="number"
                  required
                  min={VALIDATION_LIMITS.YEAR_MIN}
                  max={VALIDATION_LIMITS.YEAR_MAX}
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 font-mono text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F1E36] mb-1.5">
                  Kilometraje (km) *
                </label>
                <input
                  type="number"
                  required
                  min={0}
                  max={2500000}
                  value={mileageKm}
                  onChange={(e) => setMileageKm(e.target.value)}
                  className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 font-mono text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F1E36] mb-1.5">
                  Potencia (CV) *
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  max={3000}
                  value={powerHp}
                  onChange={(e) => setPowerHp(e.target.value)}
                  className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 font-mono text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F1E36] mb-1.5">
                  Combustible *
                </label>
                <select
                  value={fuel}
                  onChange={(e) => setFuel(e.target.value)}
                  className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-sm min-h-[44px]"
                >
                  <option value="Gasolina">Gasolina</option>
                  <option value="Diésel">Diésel</option>
                  <option value="Híbrido">Híbrido</option>
                  <option value="Eléctrico">Eléctrico</option>
                  <option value="GLP / Otros">GLP / Otros</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F1E36] mb-1.5">
                  Transmisión *
                </label>
                <input
                  type="text"
                  required
                  maxLength={40}
                  value={transmission}
                  onChange={(e) => setTransmission(e.target.value)}
                  placeholder="Manual 6 vel., Automático PDK..."
                  className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F1E36] mb-1.5">
                  Color exterior *
                </label>
                <input
                  type="text"
                  required
                  maxLength={40}
                  value={exteriorColor}
                  onChange={(e) => setExteriorColor(e.target.value)}
                  placeholder="Plata Metalizado, Rojo Corsa..."
                  className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F1E36] mb-1.5">
                  Localidad *
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Madrid, Barcelona, Valencia..."
                  className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F1E36] mb-1.5">
                  Provincia *
                </label>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={province}
                  onChange={(e) => setProvince(e.target.value)}
                  placeholder="Madrid, Vizcaya, Málaga..."
                  className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F1E36] mb-1.5">
                Descripción completa e historial *
              </label>
              <textarea
                required
                rows={5}
                minLength={VALIDATION_LIMITS.DESCRIPTION_MIN}
                maxLength={VALIDATION_LIMITS.DESCRIPTION_MAX}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Detalla historia del vehículo, mantenimiento, facturas, equipamiento y uso."
                className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F1E36] mb-1.5">
                Puntos destacados (uno por línea, máx. 12)
              </label>
              <textarea
                rows={3}
                value={highlightsText}
                onChange={(e) => setHighlightsText(e.target.value)}
                placeholder={
                  'Libro de revisiones oficial sellado\nDos llaves y manuales originales\nSin repintados'
                }
                className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 text-sm"
              />
            </div>
          </section>
        )}

        {/* PASO 2: ESTADO Y CONDICIONES DEL VEHÍCULO */}
        {step === 2 && (
          <section className="rounded-2xl bg-white border border-[#DCE3EC] p-6 sm:p-7 space-y-6">
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#0F1E36]">
                2. Estado y condiciones del vehículo
              </h2>
              <p className="mt-1 text-xs text-[#64748B]">
                Estos datos se mostrarán de forma destacada y separada en la ficha pública para
                garantizar la máxima transparencia a los compradores.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* ITV */}
              <div className="rounded-xl bg-[#F4F6F9] border border-[#DCE3EC] p-4 space-y-2.5">
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#0F1E36]">
                  ITV (selección obligatoria) *
                </label>
                <div className="space-y-2">
                  {(Object.keys(ITV_STATUS_FORM_LABELS) as ItvStatus[]).map((key) => (
                    <label
                      key={key}
                      className={`flex items-center gap-3 rounded-lg border px-3.5 py-2.5 cursor-pointer text-sm min-h-[44px] ${
                        itvStatus === key
                          ? 'border-[#0F1E36] bg-white font-semibold text-[#0F1E36]'
                          : 'border-[#DCE3EC] bg-white/70 text-[#334155]'
                      }`}
                    >
                      <input
                        type="radio"
                        name="itvStatus"
                        value={key}
                        checked={itvStatus === key}
                        onChange={() => setItvStatus(key)}
                        className="h-4 w-4 accent-[#0F1E36]"
                      />
                      <span>{ITV_STATUS_FORM_LABELS[key]}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Estado mecánico */}
              <div className="rounded-xl bg-[#F4F6F9] border border-[#DCE3EC] p-4 space-y-2.5">
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#0F1E36]">
                  Estado mecánico (selección obligatoria) *
                </label>
                <div className="space-y-2">
                  {(Object.keys(MECHANICAL_STATUS_LABELS) as MechanicalStatus[]).map((key) => (
                    <label
                      key={key}
                      className={`flex items-center gap-3 rounded-lg border px-3.5 py-2.5 cursor-pointer text-sm min-h-[44px] ${
                        mechanicalStatus === key
                          ? 'border-[#0F1E36] bg-white font-semibold text-[#0F1E36]'
                          : 'border-[#DCE3EC] bg-white/70 text-[#334155]'
                      }`}
                    >
                      <input
                        type="radio"
                        name="mechanicalStatus"
                        value={key}
                        checked={mechanicalStatus === key}
                        onChange={() => setMechanicalStatus(key)}
                        className="h-4 w-4 accent-[#0F1E36]"
                      />
                      <span>{MECHANICAL_STATUS_LABELS[key]}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#0F1E36] mb-1.5">
                  Arranque del motor *
                </label>
                <select
                  value={engineStartStatus}
                  onChange={(e) => setEngineStartStatus(e.target.value as EngineStartStatus)}
                  className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-sm min-h-[44px]"
                >
                  {(Object.keys(ENGINE_START_LABELS) as EngineStartStatus[]).map((key) => (
                    <option key={key} value={key}>
                      {ENGINE_START_LABELS[key]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F1E36] mb-1.5">
                  Capacidad de desplazamiento *
                </label>
                <select
                  value={drivableStatus}
                  onChange={(e) => setDrivableStatus(e.target.value as DrivableStatus)}
                  className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-sm min-h-[44px]"
                >
                  {(Object.keys(DRIVABLE_STATUS_LABELS) as DrivableStatus[]).map((key) => (
                    <option key={key} value={key}>
                      {DRIVABLE_STATUS_LABELS[key]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F1E36] mb-2">
                Recogida y transporte *
              </label>
              <div className="grid grid-cols-1 gap-2">
                {(Object.keys(PICKUP_CONDITION_LABELS) as PickupCondition[]).map((key) => (
                  <label
                    key={key}
                    className={`flex items-center gap-3 rounded-lg border px-4 py-3 cursor-pointer text-sm min-h-[46px] ${
                      pickupCondition === key
                        ? 'border-[#0F1E36] bg-[#EDF1F7] font-semibold text-[#0F1E36]'
                        : 'border-[#DCE3EC] bg-white text-[#334155]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="pickupCondition"
                      value={key}
                      checked={pickupCondition === key}
                      onChange={() => setPickupCondition(key)}
                      className="h-4 w-4 accent-[#0F1E36]"
                    />
                    <span>{PICKUP_CONDITION_LABELS[key]}</span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F1E36] mb-1.5">
                Observaciones sobre averías, defectos y circunstancias relevantes
              </label>
              <textarea
                rows={4}
                maxLength={VALIDATION_LIMITS.CONDITION_NOTES_MAX}
                value={conditionNotes}
                onChange={(e) => setConditionNotes(e.target.value)}
                placeholder="Describe cualquier avería conocida, defecto mecánico, fallo eléctrico, desperfecto de carrocería, elemento que no funcione o circunstancia relevante para la recogida."
                className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 text-sm"
              />
              <span className="mt-1 block text-right font-mono text-[11px] text-[#64748B]">
                {conditionNotes.length}/{VALIDATION_LIMITS.CONDITION_NOTES_MAX}
              </span>
            </div>
          </section>
        )}

        {/* PASO 3: FOTOGRAFÍAS */}
        {step === 3 && (
          <section className="rounded-2xl bg-white border border-[#DCE3EC] p-6 sm:p-7 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl font-semibold text-[#0F1E36]">
                  3. Fotografías del vehículo
                </h2>
                <p className="text-xs text-[#64748B] mt-1">
                  {isLocalPreview
                    ? 'Modo previsualización local: se muestran fotografías ficticias locales de demostración. No se suben imágenes a Firebase ni a servicios externos.'
                    : activeMediaProvider === 'cloudinary_free'
                      ? `Almacenamiento activo: Cloudinary gratuito (hasta ${maxPhotos} fotos en alta definición).`
                      : `Almacenamiento activo: compresión automática en Firestore gratuito (hasta ${maxPhotos} fotos por anuncio, 0 €).`}
                </p>
              </div>
              {isLocalPreview ? (
                <button
                  type="button"
                  disabled
                  title={LOCAL_PREVIEW_ACTION_DISABLED_MESSAGE}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#94A3B8] px-4 py-2.5 text-xs font-semibold text-white cursor-not-allowed min-h-[44px] whitespace-nowrap"
                >
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  <span>Subir fotografías (deshabilitado)</span>
                </button>
              ) : (
                <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#0F1E36] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1A2F50] transition-colors min-h-[44px] whitespace-nowrap">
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
              )}
            </div>

            {isLocalPreview && (
              <p className="rounded-lg bg-[#F8FAFC] border border-[#DCE3EC] px-3.5 py-2.5 text-xs text-[#475569]">
                {LOCAL_PREVIEW_ACTION_DISABLED_MESSAGE}
              </p>
            )}

            {uploadingPhoto && (
              <div className="space-y-1.5">
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#EDF1F7]">
                  <div
                    className="h-full bg-[#C2410C] transition-all duration-200"
                    style={{ width: `${Math.max(8, uploadProgress)}%` }}
                  />
                </div>
                <p className="font-mono text-xs tabular-nums text-[#475569]">
                  Procesando y guardando fotografía: {uploadProgress} %
                </p>
              </div>
            )}

            {uploadedPhotos.length === 0 ? (
              <div className="rounded-xl border-2 border-dashed border-[#CBD5E1] bg-[#F4F6F9] p-10 text-center space-y-2">
                <p className="text-sm font-semibold text-[#0F1E36]">
                  Todavía no has subido fotografías
                </p>
                <p className="text-xs text-[#64748B]">
                  Incluye exterior (4 ángulos), interior, vano motor, cuentakilómetros y cualquier
                  desperfecto. La primera imagen será la portada del catálogo.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                {uploadedPhotos.map((photo, idx) => (
                  <div
                    key={photo.mediaId || `${photo.url}-${idx}`}
                    className="relative overflow-hidden rounded-xl border border-[#DCE3EC] aspect-[4/3] bg-[#E5EAF2]"
                  >
                    <VehicleImage
                      src={photo.url}
                      alt={`Fotografía ${idx + 1}`}
                      className="h-full w-full object-cover"
                    />
                    <button
                      type="button"
                      disabled={isLocalPreview}
                      title={isLocalPreview ? LOCAL_PREVIEW_ACTION_DISABLED_MESSAGE : 'Eliminar fotografía'}
                      onClick={() => void handleRemovePhoto(idx)}
                      className="absolute top-2 right-2 rounded-md bg-[#0F1E36]/80 p-1.5 text-white hover:bg-[#C2410C] disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-[#0F1E36]/80"
                      aria-label="Eliminar fotografía"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                    {idx === 0 && (
                      <span className="absolute bottom-2 left-2 rounded bg-[#0F1E36]/85 px-2 py-0.5 text-[10px] font-semibold text-white">
                        {isLocalPreview ? 'Portada (demo)' : 'Portada'}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* PASO 4: VÍDEO OPCIONAL DE YOUTUBE */}
        {step === 4 && (
          <section className="rounded-2xl bg-white border border-[#DCE3EC] p-6 sm:p-7 space-y-5">
            <div className="flex items-start gap-3">
              <PlayCircle className="h-6 w-6 text-[#C2410C] shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <h2 className="font-display text-2xl font-semibold text-[#0F1E36]">
                  4. Vídeo del vehículo en YouTube (opcional)
                </h2>
                <p className="mt-1 text-xs text-[#64748B]">
                  Añade un vídeo mostrando arranque en frío, sonido del motor o recorrido exterior.
                  Los vídeos se incrustan desde YouTube y nunca se almacenan en nuestros servidores.
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F1E36] mb-1.5">
                Enlace de YouTube (opcional)
              </label>
              <input
                type="url"
                value={youtubeUrlInput}
                onChange={(e) => setYoutubeUrlInput(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=... o https://youtu.be/..."
                className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 text-sm min-h-[44px]"
              />
              {youtubeUrlInput.trim() && !youtubeParsed.valid && (
                <p className="mt-2 text-xs font-medium text-[#991B1B]">{youtubeParsed.error}</p>
              )}
              {youtubeUrlInput.trim() && youtubeParsed.valid && youtubeParsed.videoId && (
                <p className="mt-2 text-xs font-medium text-[#166534]">
                  Enlace de YouTube válido reconocido (ID:{' '}
                  <span className="font-mono">{youtubeParsed.videoId}</span>).
                </p>
              )}
            </div>

            {/* Avisos obligatorios sobre privacidad y disponibilidad de YouTube */}
            <div className="rounded-xl bg-[#FFFBEB] border border-[#FDE68A] p-4 space-y-2 text-xs text-[#92400E]">
              <p className="font-semibold">
                El vídeo debe estar configurado como público o no listado. Los vídeos privados no
                podrán reproducirse en AutoSubastas.
              </p>
              <p className="leading-relaxed">
                AutoSubastas valida el enlace de YouTube, pero no puede comprobar automáticamente la
                configuración privada del canal ni impedir que el propietario borre o cambie a
                privado el vídeo más adelante. Una vez enviado a revisión, el enlace quedará
                congelado y no podrá sustituirse.
              </p>
            </div>

            {youtubeParsed.valid && youtubeParsed.videoId && (
              <YouTubeEmbed
                videoId={youtubeParsed.videoId}
                vehicleTitle={title || `${year} ${make} ${model}`}
              />
            )}
          </section>
        )}

        {/* PASO 5: PRECIO DE RESERVA, CONDICIONES Y VERIFICACIÓN PRIVADA */}
        {step === 5 && (
          <section className="rounded-2xl bg-white border border-[#DCE3EC] p-6 sm:p-7 space-y-6">
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#0F1E36]">
                5. Precio de reserva y condiciones de subasta
              </h2>
              <p className="mt-1 text-xs text-[#64748B]">
                Define el precio de salida, la duración y, si lo deseas, un precio de reserva
                estrictamente confidencial.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#0F1E36] mb-1.5">
                  Precio de salida (€) *
                </label>
                <input
                  type="number"
                  required
                  min={VALIDATION_LIMITS.STARTING_PRICE_MIN}
                  max={VALIDATION_LIMITS.STARTING_PRICE_MAX}
                  value={startingPrice}
                  onChange={(e) => setStartingPrice(e.target.value)}
                  className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 font-mono text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F1E36] mb-1.5">
                  Incremento mínimo (€) *
                </label>
                <input
                  type="number"
                  required
                  min={VALIDATION_LIMITS.MIN_INCREMENT_MIN}
                  max={VALIDATION_LIMITS.MIN_INCREMENT_MAX}
                  value={minIncrement}
                  onChange={(e) => setMinIncrement(e.target.value)}
                  className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 font-mono text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F1E36] mb-1.5">
                  Duración (días) *
                </label>
                <select
                  value={durationDays}
                  onChange={(e) => setDurationDays(e.target.value)}
                  className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-sm min-h-[44px]"
                >
                  <option value="3">3 días</option>
                  <option value="5">5 días</option>
                  <option value="7">7 días (recomendado)</option>
                  <option value="10">10 días</option>
                  <option value="14">14 días</option>
                </select>
              </div>
            </div>

            <div className="rounded-xl bg-[#F4F6F9] border border-[#DCE3EC] p-4 space-y-3">
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasReserve}
                  onChange={(e) => setHasReserve(e.target.checked)}
                  className="h-4 w-4 accent-[#C2410C]"
                />
                <span className="text-sm font-semibold text-[#0F1E36]">
                  Establecer precio de reserva confidencial
                </span>
              </label>

              {hasReserve && (
                <div className="max-w-xs">
                  <label className="block text-xs font-semibold text-[#0F1E36] mb-1.5">
                    Precio mínimo confidencial (€) *
                  </label>
                  <input
                    type="number"
                    required={hasReserve}
                    min={Number(startingPrice) || 100}
                    value={reservePrice}
                    onChange={(e) => setReservePrice(e.target.value)}
                    placeholder="Oculto para pujadores"
                    className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 font-mono text-sm min-h-[44px]"
                  />
                  <p className="mt-1 text-[11px] text-[#64748B]">
                    Solo visible para ti y administración. Se congela al enviar a revisión.
                  </p>
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-[#EDF1F7] space-y-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#0F1E36]">
                <Lock className="h-4 w-4 text-[#C2410C]" aria-hidden="true" />
                <h3>Información privada de verificación</h3>
              </div>
              <p className="text-xs text-[#64748B]">
                {isLocalPreview
                  ? 'En la aplicación conectada estos datos permanecen privados y nunca se muestran al público. En modo previsualización no se almacena ningún dato.'
                  : 'Estos datos se guardan en una subcolección privada aislada y nunca se muestran al público.'}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#0F1E36] mb-1.5">
                    Bastidor (VIN)
                  </label>
                  <input
                    type="text"
                    maxLength={VALIDATION_LIMITS.VIN_MAX}
                    value={vin}
                    onChange={(e) => setVin(e.target.value)}
                    placeholder="Opcional"
                    className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 font-mono text-sm min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0F1E36] mb-1.5">
                    Matrícula
                  </label>
                  <input
                    type="text"
                    maxLength={VALIDATION_LIMITS.PLATE_MAX}
                    value={registrationPlate}
                    onChange={(e) => setRegistrationPlate(e.target.value)}
                    placeholder="Ej. 1234-LBC"
                    className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 font-mono text-sm min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0F1E36] mb-1.5">
                    Teléfono de contacto *
                  </label>
                  <input
                    type="tel"
                    required
                    maxLength={VALIDATION_LIMITS.PHONE_MAX}
                    value={sellerPhone}
                    onChange={(e) => setSellerPhone(e.target.value)}
                    placeholder="+34 600 000 000"
                    className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 text-sm min-h-[44px]"
                  />
                </div>
              </div>

              {isAdmin && (
                <label className="mt-2 flex items-center gap-3 pt-3 border-t border-[#EDF1F7] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={publishDirect}
                    onChange={(e) => setPublishDirect(e.target.checked)}
                    className="h-4 w-4 accent-[#C2410C]"
                  />
                  <span className="text-xs font-semibold text-[#0F1E36]">
                    Publicar directamente en estado Activo con instantánea de aprobación
                    (administrador)
                  </span>
                </label>
              )}
            </div>
          </section>
        )}

        {/* PASO 6: REVISIÓN FINAL Y DECLARACIÓN OBLIGATORIA */}
        {step === 6 && (
          <section className="rounded-2xl bg-white border border-[#DCE3EC] p-6 sm:p-7 space-y-6">
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#0F1E36]">
                6. Revisión final y declaración del vendedor
              </h2>
              <p className="mt-1 text-xs text-[#64748B]">
                Revisa todos los datos antes de confirmar. Puedes guardar como borrador para seguir
                editando más tarde o enviar definitivamente a revisión.
              </p>
            </div>

            {/* Aviso de inmutabilidad */}
            <div className="rounded-xl bg-[#0F1E36] text-white p-4 flex items-start gap-3">
              <ShieldAlert className="h-5 w-5 text-[#FDBA74] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-xs leading-relaxed text-[#E2E8F0]">
                <p className="font-semibold text-white">
                  Política de inmutabilidad estricta al enviar a revisión
                </p>
                <p className="mt-1">
                  En cuanto envíes este anuncio a revisión, quedará completamente congelado: ni tú
                  ni un administrador podréis alterar marca, modelo, kilometraje, descripción,
                  precio de reserva, ITV, estado mecánico, recogida, fotografías ni vídeo. Si
                  necesitas hacer cambios futuros antes de aprobarlo, guárdalo ahora como borrador.
                </p>
              </div>
            </div>

            {/* Resumen compacto */}
            <div className="rounded-xl bg-[#F4F6F9] border border-[#DCE3EC] p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-semibold text-[#0F1E36]">
                    {title || `${year} ${make} ${model}`}
                  </h3>
                  <p className="text-xs text-[#475569] mt-0.5">
                    {make} {model} · {year} · {formatKilometers(Number(mileageKm) || 0)} ·{' '}
                    {location}, {province}
                  </p>
                </div>
                <VehicleConditionCompactLabels
                  itvStatus={itvStatus}
                  mechanicalStatus={mechanicalStatus}
                  drivableStatus={drivableStatus}
                  pickupCondition={pickupCondition || undefined}
                  compact
                />
              </div>

              <dl className="grid grid-cols-2 sm:grid-cols-3 gap-4 pt-3 border-t border-[#DCE3EC] text-xs">
                <div>
                  <dt className="text-[#64748B]">Precio de salida</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-[#0F1E36]">
                    {formatCurrencyEur(Number(startingPrice) || 0)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#64748B]">Reserva confidencial</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-[#0F1E36]">
                    {hasReserve && Number(reservePrice) > 0
                      ? formatCurrencyEur(Number(reservePrice))
                      : 'Sin reserva'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#64748B]">Duración / Incremento</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-[#0F1E36]">
                    {durationDays} días · +{formatCurrencyEur(Number(minIncrement) || 0)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#64748B]">Arranque / Desplazamiento</dt>
                  <dd className="mt-0.5 font-medium text-[#1E293B]">
                    {ENGINE_START_LABELS[engineStartStatus]} ·{' '}
                    {DRIVABLE_STATUS_LABELS[drivableStatus]}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#64748B]">Recogida y transporte</dt>
                  <dd className="mt-0.5 font-medium text-[#1E293B]">
                    {getPickupConditionLabel(pickupCondition || undefined)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#64748B]">Medios adjuntos</dt>
                  <dd className="mt-0.5 font-medium text-[#1E293B]">
                    {uploadedPhotos.length} fotos
                    {youtubeParsed.videoId ? ' + Vídeo YouTube' : ' (sin vídeo)'}
                  </dd>
                </div>
              </dl>
            </div>

            {/* Declaración obligatoria literal */}
            <label className="flex items-start gap-3.5 rounded-xl border-2 border-[#0F1E36]/20 bg-[#F8FAFC] p-4 cursor-pointer">
              <input
                type="checkbox"
                checked={declarationAccepted}
                onChange={(e) => setDeclarationAccepted(e.target.checked)}
                className="mt-1 h-5 w-5 accent-[#C2410C] shrink-0"
                required
              />
              <span className="text-sm font-medium text-[#0F1E36] leading-relaxed">
                «{SELLER_DECLARATION_TEXT}»
              </span>
            </label>
          </section>
        )}

        {error && (
          <p className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-4 py-3 text-sm text-[#991B1B]">
            {error}
          </p>
        )}

        {draftSavedMsg && (
          <p className="rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] px-4 py-3 text-sm font-medium text-[#166534]">
            {draftSavedMsg}
          </p>
        )}

        {isLocalPreview && step >= 5 && (
          <p className="rounded-xl bg-[#F8FAFC] border border-[#DCE3EC] px-4 py-3 text-xs text-[#475569]">
            {LOCAL_PREVIEW_ACTION_DISABLED_MESSAGE} No se guardará ningún borrador ni se publicará
            ningún vehículo real.
          </p>
        )}

        {/* Barra de navegación del asistente */}
        <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
          <div className="flex items-center gap-2.5">
            {step > 1 ? (
              <button
                type="button"
                onClick={handlePrevStep}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#DCE3EC] bg-white px-5 py-3 text-sm font-semibold text-[#0F1E36] hover:bg-[#F4F6F9] min-h-[46px]"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Paso anterior</span>
              </button>
            ) : (
              <Link
                to="/"
                className="inline-flex items-center justify-center rounded-lg border border-[#DCE3EC] bg-white px-5 py-3 text-sm font-semibold text-[#475569] hover:text-[#0F1E36] min-h-[46px]"
              >
                Cancelar
              </Link>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            {step >= 5 && (
              <button
                type="button"
                disabled={savingDraft || submitting || uploadingPhoto || isLocalPreview}
                title={isLocalPreview ? LOCAL_PREVIEW_ACTION_DISABLED_MESSAGE : undefined}
                onClick={() => void handleSaveDraft()}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#0F1E36] bg-white px-5 py-3 text-sm font-semibold text-[#0F1E36] hover:bg-[#EDF1F7] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-white min-h-[46px]"
              >
                <Save className="h-4 w-4" aria-hidden="true" />
                <span>
                  {savingDraft
                    ? 'Guardando borrador...'
                    : isLocalPreview
                      ? 'Guardar borrador (deshabilitado)'
                      : 'Guardar como borrador'}
                </span>
              </button>
            )}

            {step < 6 ? (
              <button
                type="button"
                disabled={uploadingPhoto}
                onClick={handleNextStep}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F1E36] px-6 py-3 text-sm font-semibold text-white hover:bg-[#1A2F50] disabled:opacity-60 min-h-[46px]"
              >
                <span>Siguiente paso</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={
                  submitting || savingDraft || uploadingPhoto || !declarationAccepted || isLocalPreview
                }
                title={isLocalPreview ? LOCAL_PREVIEW_ACTION_DISABLED_MESSAGE : undefined}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#C2410C] px-7 py-3 text-sm font-semibold text-white hover:bg-[#9A3412] disabled:opacity-50 disabled:cursor-not-allowed transition-colors min-h-[46px]"
              >
                <span>
                  {isLocalPreview
                    ? 'Envío deshabilitado en previsualización'
                    : submitting
                      ? 'Enviando anuncio...'
                      : isAdmin && publishDirect
                        ? 'Publicar ahora en directo'
                        : 'Enviar definitivamente a revisión'}
                </span>
              </button>
            )}
          </div>
        </div>
      </form>
    </main>
  );
};
