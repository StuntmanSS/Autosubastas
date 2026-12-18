import React from 'react';
import {
  AlertTriangle,
  Car,
  CheckCircle2,
  FileCheck2,
  HelpCircle,
  Power,
  ShieldCheck,
  Truck,
  Wrench,
} from 'lucide-react';
import {
  DRIVABLE_STATUS_LABELS,
  ENGINE_START_LABELS,
  ITV_STATUS_LABELS,
  MECHANICAL_STATUS_LABELS,
  MECHANICAL_STATUS_SHORT_LABELS,
  formatDateTimeEs,
  getVehicleTransportSummary,
  resolveDrivableStatus,
  resolveEngineStartStatus,
  resolveItvStatus,
  resolveMechanicalStatus,
} from '../lib/format';
import {
  SELLER_DECLARATION_TEXT,
  type Auction,
  type DrivableStatus,
  type ItvStatus,
  type MechanicalStatus,
  type PickupCondition,
} from '../types/models';

function getItvTone(status: ItvStatus): { box: string; icon: React.ReactNode } {
  switch (status) {
    case 'en_vigor':
      return {
        box: 'border-[#BBF7D0] bg-[#F0FDF4] text-[#166534]',
        icon: <FileCheck2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      };
    case 'caducada':
      return {
        box: 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]',
        icon: <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      };
    case 'sin_itv':
      return {
        box: 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]',
        icon: <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      };
    default:
      return {
        box: 'border-[#DCE3EC] bg-[#F4F6F9] text-[#475569]',
        icon: <HelpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      };
  }
}

function getMechanicalTone(status: MechanicalStatus): { box: string; icon: React.ReactNode } {
  switch (status) {
    case 'funciona_correctamente':
      return {
        box: 'border-[#BBF7D0] bg-[#F0FDF4] text-[#166534]',
        icon: <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      };
    case 'funciona_con_averias':
      return {
        box: 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]',
        icon: <Wrench className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      };
    case 'averiado':
      return {
        box: 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]',
        icon: <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      };
    default:
      return {
        box: 'border-[#DCE3EC] bg-[#F4F6F9] text-[#475569]',
        icon: <HelpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      };
  }
}

function getDrivableTone(status: DrivableStatus): { box: string; icon: React.ReactNode } {
  switch (status) {
    case 'se_desplaza':
      return {
        box: 'border-[#BBF7D0] bg-[#F0FDF4] text-[#166534]',
        icon: <Car className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      };
    case 'no_se_desplaza':
      return {
        box: 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]',
        icon: <Truck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      };
    default:
      return {
        box: 'border-[#DCE3EC] bg-[#F4F6F9] text-[#475569]',
        icon: <HelpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      };
  }
}

/**
 * Etiquetas claras e independientes de ITV, Estado Mecánico, Desplazamiento y Recogida/Transporte
 * para tarjetas, encabezados, cuenta de usuario y moderación.
 * La necesidad de transporte se basa EXCLUSIVAMENTE en `drivableStatus` (jamás en la ITV).
 */
export const VehicleConditionCompactLabels: React.FC<{
  itvStatus?: ItvStatus;
  mechanicalStatus?: MechanicalStatus;
  drivableStatus?: DrivableStatus;
  pickupCondition?: PickupCondition;
  showTransport?: boolean;
  compact?: boolean;
}> = ({
  itvStatus,
  mechanicalStatus,
  drivableStatus,
  pickupCondition,
  showTransport = true,
  compact = false,
}) => {
  const itv = resolveItvStatus(itvStatus);
  const mech = resolveMechanicalStatus(mechanicalStatus);
  const itvTone = getItvTone(itv);
  const mechTone = getMechanicalTone(mech);

  const transport = getVehicleTransportSummary({ drivableStatus, pickupCondition });
  const drivableTone = getDrivableTone(transport.drivableStatus);

  return (
    <div
      className="flex flex-wrap items-center gap-1.5"
      aria-label="Estado de ITV, mecánica, desplazamiento y transporte"
    >
      <span
        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold leading-tight ${itvTone.box}`}
      >
        {itvTone.icon}
        <span>{ITV_STATUS_LABELS[itv]}</span>
      </span>

      <span
        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold leading-tight ${mechTone.box}`}
      >
        {mechTone.icon}
        <span>
          {compact ? MECHANICAL_STATUS_SHORT_LABELS[mech] : MECHANICAL_STATUS_LABELS[mech]}
        </span>
      </span>

      {showTransport && (
        <span
          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold leading-tight ${drivableTone.box}`}
        >
          {drivableTone.icon}
          <span>
            {transport.requiresTransport
              ? transport.drivableCompactLabel
              : compact
                ? transport.drivableCompactLabel
                : transport.drivableFullLabel}
          </span>
        </span>
      )}

      {showTransport && (
        <span
          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold leading-tight ${
            transport.pickupSpecified
              ? 'border-[#DCE3EC] bg-[#F8FAFC] text-[#1E293B]'
              : 'border-[#DCE3EC] bg-[#F4F6F9] text-[#475569]'
          }`}
        >
          {transport.pickupSpecified ? (
            <Truck className="h-3.5 w-3.5 shrink-0 text-[#475569]" aria-hidden="true" />
          ) : (
            <HelpCircle className="h-3.5 w-3.5 shrink-0 text-[#64748B]" aria-hidden="true" />
          )}
          <span>{compact ? transport.pickupCompactLabel : transport.pickupFullLabel}</span>
        </span>
      )}
    </div>
  );
};

/**
 * Bloque público estructurado y visible (móvil y escritorio) con las 5 condiciones
 * claramente diferenciadas: 1. ITV, 2. Estado mecánico, 3. Arranque del motor,
 * 4. Capacidad de desplazamiento y 5. Recogida y transporte.
 */
export const VehicleConditionPanel: React.FC<{ auction: Auction }> = ({ auction }) => {
  const itv = resolveItvStatus(auction.itvStatus);
  const mech = resolveMechanicalStatus(auction.mechanicalStatus);
  const engine = resolveEngineStartStatus(auction.engineStartStatus);
  const drivable = resolveDrivableStatus(auction.drivableStatus);

  const itvTone = getItvTone(itv);
  const mechTone = getMechanicalTone(mech);
  const transport = getVehicleTransportSummary({
    drivableStatus: drivable,
    pickupCondition: auction.pickupCondition,
  });

  return (
    <section className="rounded-xl bg-white border border-[#DCE3EC] p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-semibold text-[#0F1E36]">
            Estado y condiciones del vehículo
          </h2>
          <p className="mt-0.5 text-xs text-[#64748B]">
            Información declarada por el vendedor e inmutable desde el envío a revisión.
          </p>
        </div>
        <VehicleConditionCompactLabels
          itvStatus={itv}
          mechanicalStatus={mech}
          drivableStatus={drivable}
          pickupCondition={auction.pickupCondition}
          compact
        />
      </div>

      {/* 1. ITV y 2. Estado mecánico claramente diferenciados */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className={`rounded-lg border p-3.5 ${itvTone.box}`}>
          <span className="block text-[11px] font-semibold uppercase tracking-wide opacity-80">
            1. ITV
          </span>
          <div className="mt-1 flex items-center gap-2 text-sm font-semibold">
            {itvTone.icon}
            <span>{ITV_STATUS_LABELS[itv]}</span>
          </div>
        </div>

        <div className={`rounded-lg border p-3.5 ${mechTone.box}`}>
          <span className="block text-[11px] font-semibold uppercase tracking-wide opacity-80">
            2. Estado mecánico
          </span>
          <div className="mt-1 flex items-center gap-2 text-sm font-semibold">
            {mechTone.icon}
            <span>{MECHANICAL_STATUS_LABELS[mech]}</span>
          </div>
        </div>
      </div>

      {/* 3. Arranque del motor, 4. Capacidad de desplazamiento y 5. Recogida y transporte (visibles también en móvil) */}
      <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1 border-t border-[#EDF1F7] text-sm">
        <div className="pt-3">
          <dt className="flex items-center gap-1.5 text-xs font-medium text-[#64748B]">
            <Power className="h-3.5 w-3.5 text-[#0F1E36]" aria-hidden="true" />
            <span>3. Arranque del motor</span>
          </dt>
          <dd className="mt-1 font-semibold text-[#1E293B]">{ENGINE_START_LABELS[engine]}</dd>
        </div>

        <div className="pt-3">
          <dt className="flex items-center gap-1.5 text-xs font-medium text-[#64748B]">
            <Car className="h-3.5 w-3.5 text-[#0F1E36]" aria-hidden="true" />
            <span>4. Capacidad de desplazamiento</span>
          </dt>
          <dd className="mt-1 space-y-1.5">
            <span className="block font-semibold text-[#1E293B]">
              {DRIVABLE_STATUS_LABELS[drivable]}
            </span>
            {transport.requiresTransport && (
              <span className="inline-flex items-center gap-1 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-2 py-0.5 text-[11px] font-semibold text-[#991B1B]">
                <Truck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>REQUIERE TRANSPORTE</span>
              </span>
            )}
          </dd>
        </div>

        <div className="pt-3">
          <dt className="flex items-center gap-1.5 text-xs font-medium text-[#64748B]">
            <Truck className="h-3.5 w-3.5 text-[#0F1E36]" aria-hidden="true" />
            <span>5. Recogida y transporte</span>
          </dt>
          <dd
            className={`mt-1 font-semibold ${
              transport.pickupSpecified ? 'text-[#1E293B]' : 'text-[#475569]'
            }`}
          >
            {transport.pickupFullLabel}
          </dd>
        </div>
      </dl>

      {/* Observaciones del vendedor */}
      {auction.conditionNotes && auction.conditionNotes.trim().length > 0 && (
        <div className="rounded-lg bg-[#F4F6F9] border border-[#DCE3EC] p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-[#0F1E36]">
            Observaciones sobre averías, carrocería y defectos conocidos
          </h3>
          <p className="mt-1.5 text-sm text-[#334155] leading-relaxed whitespace-pre-line">
            {auction.conditionNotes}
          </p>
        </div>
      )}

      {/* Confirmación de declaración de veracidad */}
      {auction.sellerDeclarationAccepted && (
        <div className="flex items-start gap-2.5 pt-3 border-t border-[#EDF1F7] text-xs text-[#475569]">
          <ShieldCheck className="h-4 w-4 text-[#166534] shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="font-medium text-[#1E293B]">Declaración del vendedor registrada</p>
            <p className="mt-0.5 italic text-[#475569]">«{SELLER_DECLARATION_TEXT}»</p>
            {auction.sellerDeclarationAt && (
              <p className="mt-1 font-mono text-[11px] text-[#64748B]">
                Firmada digitalmente el {formatDateTimeEs(auction.sellerDeclarationAt)}
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
