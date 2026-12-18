import React from 'react';
import { Link } from 'react-router-dom';
import { PWAInstallButton } from './PWAComponents';

export const Footer: React.FC = () => {
  return (
    <footer className="mt-20 bg-[#0F1E36] text-white">
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-12">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-4">
          <div className="md:col-span-2">
            <Link to="/" className="inline-flex items-center gap-2.5">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white text-[#0F1E36] font-display text-sm font-bold">
                AS
              </span>
              <span className="font-display text-xl font-semibold tracking-tight text-white">
                AutoSubastas
              </span>
            </Link>
            <p className="mt-3.5 max-w-md text-sm text-[#CBD5E1] leading-relaxed">
              Portal español de subastas online para vehículos clásicos, deportivos, de colección
              y de segunda mano. Anuncios inmutables tras aprobación, estado mecánico e ITV
              declarados y pujas auditadas en tiempo real.
            </p>
            <div className="mt-5">
              <PWAInstallButton variant="compact" />
            </div>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
              Plataforma
            </h3>
            <ul className="mt-3.5 space-y-2.5 text-sm text-[#E2E8F0]">
              <li>
                <Link to="/" className="hover:text-white transition-colors">
                  Subastas activas
                </Link>
              </li>
              <li>
                <Link to="/publicar" className="hover:text-white transition-colors">
                  Publicar vehículo
                </Link>
              </li>
              <li>
                <Link to="/como-funciona" className="hover:text-white transition-colors">
                  Cómo funciona y normas
                </Link>
              </li>
              <li>
                <Link to="/mi-cuenta" className="hover:text-white transition-colors">
                  Área de usuario
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
              Garantías técnicas
            </h3>
            <ul className="mt-3.5 space-y-2.5 text-sm text-[#CBD5E1]">
              <li>Fichas inmutables con instantánea de aprobación</li>
              <li>Estado mecánico, ITV y recogida visibles</li>
              <li>Pujas atómicas con protección anti-sniping</li>
              <li>Precios de reserva estrictamente confidenciales</li>
            </ul>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-white/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#94A3B8]">
          <p>© {new Date().getFullYear()} AutoSubastas. Todos los derechos reservados.</p>
          <p>España · Precios en euros (€)</p>
        </div>
      </div>
    </footer>
  );
};
