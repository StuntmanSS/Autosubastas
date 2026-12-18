import React from 'react';
import { Link } from 'react-router-dom';
import { FileCheck2, Lock, ShieldCheck, Video } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export const HowItWorksPage: React.FC = () => {
  const { settings } = useAuth();

  return (
    <main className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-10 sm:py-14 space-y-10">
      <header className="rounded-2xl bg-[#0F1E36] text-white p-7 sm:p-9">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#EA580C]">
          Transparencia y garantías técnicas
        </span>
        <h1 className="mt-2 font-display text-3xl sm:text-4xl font-semibold text-white">
          Cómo funciona AutoSubastas
        </h1>
        <p className="mt-3 max-w-2xl text-sm sm:text-base text-[#CBD5E1] leading-relaxed">
          Un sistema transparente para comprar y vender vehículos clásicos, deportivos, de
          colección y de segunda mano mediante pujas verificadas, anuncios inmutables y estado
          mecánico declarado con claridad.
        </p>
      </header>

      <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="rounded-xl bg-white border border-[#DCE3EC] p-6">
          <h2 className="font-display text-lg font-semibold text-[#0F1E36]">Visitante</h2>
          <p className="mt-2 text-sm text-[#475569] leading-relaxed">
            Consulta todo el catálogo, revisa fotografías, vídeos de YouTube verificados, estado
            de ITV y mecánica, y sigue las pujas y cuentas atrás en tiempo real.
          </p>
        </div>

        <div className="rounded-xl bg-white border border-[#DCE3EC] p-6">
          <h2 className="font-display text-lg font-semibold text-[#0F1E36]">Usuario registrado</h2>
          <p className="mt-2 text-sm text-[#475569] leading-relaxed">
            Guarda borradores antes de enviar, declara el estado real del vehículo, puja con
            confirmación en dos pasos y recibe avisos si superan tu oferta.
          </p>
        </div>

        <div className="rounded-xl bg-white border border-[#DCE3EC] p-6">
          <h2 className="font-display text-lg font-semibold text-[#0F1E36]">Moderación y control</h2>
          <p className="mt-2 text-sm text-[#475569] leading-relaxed">
            Cada vehículo se revisa antes de abrir pujas. Los precios de reserva, bastidores y
            teléfonos permanecen aislados y nunca se exponen al público.
          </p>
        </div>
      </section>

      <section className="rounded-xl bg-white border border-[#DCE3EC] p-6 sm:p-8 space-y-5">
        <div className="flex items-center gap-2.5">
          <Lock className="h-5 w-5 text-[#0F1E36]" aria-hidden="true" />
          <h2 className="font-display text-2xl font-semibold text-[#0F1E36]">
            Ciclo inmutable de cada anuncio
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div className="rounded-lg bg-[#F4F6F9] border border-[#DCE3EC] p-4">
            <h3 className="font-semibold text-[#0F1E36]">1. Borrador editable</h3>
            <p className="mt-1 text-xs text-[#475569] leading-relaxed">
              Mientras preparas el anuncio puedes editar datos técnicos, fotografías, vídeo de
              YouTube, precio de reserva y condiciones de recogida.
            </p>
          </div>
          <div className="rounded-lg bg-[#F4F6F9] border border-[#DCE3EC] p-4">
            <h3 className="font-semibold text-[#0F1E36]">2. Pendiente de revisión (congelado)</h3>
            <p className="mt-1 text-xs text-[#475569] leading-relaxed">
              Al aceptar la declaración de veracidad y enviarlo a moderación, el anuncio y sus
              medios quedan bloqueados en Firestore sin posibilidad de edición.
            </p>
          </div>
          <div className="rounded-lg bg-[#F4F6F9] border border-[#DCE3EC] p-4">
            <h3 className="font-semibold text-[#0F1E36]">3. Aprobado y activo (inmutable)</h3>
            <p className="mt-1 text-xs text-[#475569] leading-relaxed">
              Se guarda atómicamente una instantánea inmutable de lo aprobado. Ni el vendedor ni un
              administrador pueden alterar los datos del vehículo mientras la subasta está abierta.
            </p>
          </div>
          <div className="rounded-lg bg-[#F4F6F9] border border-[#DCE3EC] p-4">
            <h3 className="font-semibold text-[#0F1E36]">4. Rechazado con historial de versiones</h3>
            <p className="mt-1 text-xs text-[#475569] leading-relaxed">
              Si un anuncio se rechaza, permanece intacto como historial y el vendedor puede
              presentar una nueva versión corregida (v2, v3...) para una nueva revisión completa.
            </p>
          </div>
        </div>
      </section>

      <section className="rounded-xl bg-white border border-[#DCE3EC] p-6 sm:p-8 space-y-5">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-5 w-5 text-[#166534]" aria-hidden="true" />
          <h2 className="font-display text-2xl font-semibold text-[#0F1E36]">
            Normas de puja, estado y vídeo
          </h2>
        </div>
        <ul className="space-y-3 text-sm text-[#334155] list-disc pl-5 leading-relaxed">
          <li>
            <strong>Transacciones atómicas en servidor:</strong> cuando varios usuarios pujan a la
            vez, Firestore valida de forma atómica el importe, la hora del servidor, la reserva
            confidencial y el orden exacto de llegada.
          </li>
          <li>
            <strong>Protección anti-sniping:</strong> si entra una puja en los últimos{' '}
            {Math.round(settings.antiSnipingWindowSeconds / 60)} minutos, el cierre se amplía
            automáticamente {Math.round(settings.antiSnipingExtensionSeconds / 60)} minutos para
            evitar pujas de último segundo imposibles de igualar.
          </li>
          <li>
            <strong>ITV y estado mecánico siempre visibles:</strong> cada vehículo declara por
            separado su situación de ITV, estado mecánico, arranque, desplazamiento y recogida con
            declaración firmada por el vendedor.
          </li>
          <li>
            <strong>Vídeos opcionales mediante YouTube:</strong> AutoSubastas no almacena archivos
            de vídeo; únicamente acepta enlaces oficiales de YouTube incrustados de forma segura.
          </li>
          <li>
            <strong>Sin auto-pujas y sin comisiones iniciales:</strong> las reglas de Firestore
            impiden que un vendedor puje sobre sus propios lotes y actualmente el uso es gratuito
            (0 €).
          </li>
        </ul>

        <div className="flex flex-wrap items-center gap-4 pt-2 text-xs text-[#64748B]">
          <span className="inline-flex items-center gap-1.5">
            <FileCheck2 className="h-3.5 w-3.5 text-[#0F1E36]" aria-hidden="true" />
            Instantáneas inmutables verificables
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Video className="h-3.5 w-3.5 text-[#0F1E36]" aria-hidden="true" />
            Reproducción segura con youtube-nocookie.com
          </span>
        </div>
      </section>

      <div className="flex flex-wrap gap-3">
        <Link
          to="/"
          className="rounded-lg bg-[#0F1E36] px-6 py-3 text-sm font-semibold text-white hover:bg-[#1E293B] transition-colors"
        >
          Explorar subastas activas
        </Link>
        <Link
          to="/publicar"
          className="rounded-lg bg-[#C2410C] px-6 py-3 text-sm font-semibold text-white hover:bg-[#9A3412] transition-colors"
        >
          Publicar mi vehículo
        </Link>
      </div>
    </main>
  );
};
