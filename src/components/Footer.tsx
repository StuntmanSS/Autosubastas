import React from 'react';
import { Link } from 'react-router-dom';
import { PWAInstallButton } from './PWAComponents';

export const Footer: React.FC = () => {
  return (
    <footer className="mt-20 border-t border-[#E4E6E8] bg-white">
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-12">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-4">
          <div className="md:col-span-2">
            <Link
              to="/"
              className="font-display text-xl font-semibold tracking-tight text-[#111315]"
            >
              AutoSubastas
            </Link>
            <p className="mt-3 max-w-md text-sm text-[#555D66] leading-relaxed">
              Portal español de subastas online para vehículos clásicos, deportivos, de colección
              y segunda mano. Pujas auditadas en tiempo real y enlaces individuales listos para
              compartir en redes sociales.
            </p>
            <div className="mt-5">
              <PWAInstallButton variant="compact" />
            </div>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-[#111315]">Plataforma</h3>
            <ul className="mt-3 space-y-2.5 text-sm text-[#555D66]">
              <li>
                <Link to="/" className="hover:text-[#111315] transition-colors">
                  Subastas activas
                </Link>
              </li>
              <li>
                <Link to="/publicar" className="hover:text-[#111315] transition-colors">
                  Publicar vehículo
                </Link>
              </li>
              <li>
                <Link to="/como-funciona" className="hover:text-[#111315] transition-colors">
                  Cómo funciona y normas
                </Link>
              </li>
              <li>
                <Link to="/mi-cuenta" className="hover:text-[#111315] transition-colors">
                  Área de usuario
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-[#111315]">Garantías</h3>
            <ul className="mt-3 space-y-2.5 text-sm text-[#555D66]">
              <li>0 € de comisión en lanzamiento</li>
              <li>Pujas verificadas con protección anti-sniping</li>
              <li>Precios de reserva estrictamente privados</li>
              <li>Historial de actividad auditable</li>
            </ul>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-[#E4E6E8] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#6B7280]">
          <p>© {new Date().getFullYear()} AutoSubastas. Todos los derechos reservados.</p>
          <p>España · Precios en euros (€)</p>
        </div>
      </div>
    </footer>
  );
};
