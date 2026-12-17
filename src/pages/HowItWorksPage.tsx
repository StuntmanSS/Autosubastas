import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export const HowItWorksPage: React.FC = () => {
  const { settings } = useAuth();

  return (
    <main className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-10 sm:py-14 space-y-12">
      <header className="max-w-2xl">
        <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#111315]">
          Cómo funciona AutoSubastas
        </h1>
        <p className="mt-3 text-base text-[#555D66] leading-relaxed">
          Un sistema transparente para comprar y vender vehículos clásicos, deportivos, de
          colección y de segunda mano mediante pujas verificadas en tiempo real.
        </p>
      </header>

      <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="rounded-xl bg-white border border-[#E4E6E8] p-6">
          <h2 className="font-display text-lg font-semibold text-[#111315]">Visitante</h2>
          <p className="mt-2 text-sm text-[#555D66] leading-relaxed">
            Consulta todo el catálogo, revisa fotografías en alta definición, sigue los precios y
            tiempos restantes en directo y comparte cualquier vehículo con su enlace único.
          </p>
        </div>

        <div className="rounded-xl bg-white border border-[#E4E6E8] p-6">
          <h2 className="font-display text-lg font-semibold text-[#111315]">Usuario registrado</h2>
          <p className="mt-2 text-sm text-[#555D66] leading-relaxed">
            Publica vehículos con o sin reserva confidencial, puja en tiempo real, guarda subastas
            favoritas, recibe avisos si superan tu puja y consulta tu historial completo.
          </p>
        </div>

        <div className="rounded-xl bg-white border border-[#E4E6E8] p-6">
          <h2 className="font-display text-lg font-semibold text-[#111315]">Moderación y control</h2>
          <p className="mt-2 text-sm text-[#555D66] leading-relaxed">
            Cada vehículo se revisa antes de abrir pujas. Los precios de reserva, bastidores y
            teléfonos permanecen aislados y nunca se exponen al público.
          </p>
        </div>
      </section>

      <section className="rounded-xl bg-white border border-[#E4E6E8] p-6 sm:p-8 space-y-5">
        <h2 className="font-display text-2xl font-semibold text-[#111315]">
          Normas de puja y garantías
        </h2>
        <ul className="space-y-3 text-sm text-[#374151] list-disc pl-5 leading-relaxed">
          <li>
            <strong>Transacciones atómicas en servidor:</strong> cuando varios usuarios pujan a la
            vez, Firestore valida de forma atómica el importe, la hora del servidor y el orden
            exacto de llegada.
          </li>
          <li>
            <strong>Protección anti-sniping:</strong> si entra una puja en los últimos{' '}
            {Math.round(settings.antiSnipingWindowSeconds / 60)} minutos, el cierre se amplía
            automáticamente {Math.round(settings.antiSnipingExtensionSeconds / 60)} minutos para
            evitar pujas de último segundo imposibles de igualar.
          </li>
          <li>
            <strong>Sin auto-pujas:</strong> las reglas de base de datos bloquean técnicamente que
            un vendedor pueda pujar sobre sus propios vehículos.
          </li>
          <li>
            <strong>Lanzamiento gratuito:</strong> actualmente las comisiones de comprador y
            vendedor están desactivadas (0 €).
          </li>
        </ul>
      </section>

      <div className="flex flex-wrap gap-4">
        <Link
          to="/"
          className="rounded-lg bg-[#111315] px-6 py-3 text-sm font-medium text-white hover:bg-[#272B30] transition-colors"
        >
          Explorar subastas activas
        </Link>
        <Link
          to="/publicar"
          className="rounded-lg bg-[#B91C1C] px-6 py-3 text-sm font-semibold text-white hover:bg-[#991B1B] transition-colors"
        >
          Publicar mi vehículo
        </Link>
      </div>
    </main>
  );
};
