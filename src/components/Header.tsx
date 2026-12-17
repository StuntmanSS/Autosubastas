import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronDown, LogOut, Menu, PlusCircle, Shield, User, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { PWAInstallButton } from './PWAComponents';

export const Header: React.FC = () => {
  const { firebaseUser, userAccount, isAdmin, openAuthModal, logout } = useAuth();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMobileOpen(false);
    setMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const navLinkClass = (path: string) =>
    `text-sm font-medium transition-colors whitespace-nowrap shrink-0 pb-0.5 ${
      location.pathname === path
        ? 'text-[#111315] border-b border-[#B91C1C]'
        : 'text-[#555D66] hover:text-[#111315]'
    }`;

  return (
    <header className="sticky top-0 z-40 h-16 bg-white/95 backdrop-blur-sm border-b border-[#E4E6E8]">
      <div className="mx-auto flex h-full max-w-[1280px] items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
        {/* Zona 1: Wordmark limpio en una sola línea */}
        <Link
          to="/"
          className="font-display text-xl font-semibold tracking-tight text-[#111315] whitespace-nowrap shrink-0"
        >
          AutoSubastas
        </Link>

        {/* Zona 2: Enlaces de navegación sobrios en una sola línea */}
        <nav
          aria-label="Navegación principal"
          className="hidden md:flex items-center gap-7"
        >
          <Link to="/" className={navLinkClass('/')}>
            Subastas
          </Link>
          <Link to="/publicar" className={navLinkClass('/publicar')}>
            Publicar
          </Link>
          <Link to="/como-funciona" className={navLinkClass('/como-funciona')}>
            Cómo funciona
          </Link>
          {firebaseUser && (
            <Link to="/mi-cuenta" className={navLinkClass('/mi-cuenta')}>
              Mi cuenta
            </Link>
          )}
          {isAdmin && (
            <Link to="/admin" className={navLinkClass('/admin')}>
              Administración
            </Link>
          )}
        </nav>

        {/* Zona 3: Acción principal única */}
        <div className="flex items-center gap-3 shrink-0">
          {!firebaseUser ? (
            <button
              type="button"
              onClick={() => openAuthModal()}
              className="hidden md:inline-flex items-center justify-center rounded-lg bg-[#111315] px-4 py-2 text-sm font-medium text-white hover:bg-[#272B30] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
            >
              Acceder
            </button>
          ) : (
            <div className="relative hidden md:block" ref={dropdownRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                className="inline-flex items-center gap-2 rounded-lg border border-[#E4E6E8] bg-white px-3.5 py-2 text-sm font-medium text-[#111315] hover:bg-[#F8F8F6] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
                aria-expanded={menuOpen}
              >
                <span className="max-w-[140px] truncate">
                  {userAccount?.displayName || firebaseUser.displayName || 'Mi perfil'}
                </span>
                <ChevronDown className="h-4 w-4 text-[#555D66] shrink-0" aria-hidden="true" />
              </button>

              {menuOpen && (
                <div className="absolute right-0 mt-2 w-60 rounded-xl bg-white border border-[#E4E6E8] shadow-lg p-2 z-50">
                  <div className="px-3 py-2 border-b border-[#E4E6E8]">
                    <p className="text-xs font-medium text-[#111315] truncate">
                      {userAccount?.displayName || firebaseUser.displayName}
                    </p>
                    <p className="text-xs text-[#555D66] truncate">{firebaseUser.email}</p>
                    <p className="mt-1 text-[11px] font-medium text-[#B91C1C]">
                      {isAdmin ? 'Administrador general' : 'Usuario registrado'}
                    </p>
                  </div>

                  <div className="py-1">
                    <Link
                      to="/mi-cuenta"
                      className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-[#111315] hover:bg-[#F8F8F6]"
                    >
                      <User className="h-4 w-4 text-[#555D66]" aria-hidden="true" />
                      <span>Mi cuenta</span>
                    </Link>
                    <Link
                      to="/publicar"
                      className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-[#111315] hover:bg-[#F8F8F6]"
                    >
                      <PlusCircle className="h-4 w-4 text-[#555D66]" aria-hidden="true" />
                      <span>Publicar vehículo</span>
                    </Link>
                    {isAdmin && (
                      <Link
                        to="/admin"
                        className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-[#111315] hover:bg-[#F8F8F6]"
                      >
                        <Shield className="h-4 w-4 text-[#B91C1C]" aria-hidden="true" />
                        <span>Panel de administración</span>
                      </Link>
                    )}
                  </div>

                  <div className="px-2 py-1.5 border-t border-[#E4E6E8] space-y-1.5">
                    <PWAInstallButton variant="block" />
                    <button
                      type="button"
                      onClick={() => void logout()}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-[#555D66] hover:bg-[#F8F8F6] hover:text-[#111315]"
                    >
                      <LogOut className="h-4 w-4" aria-hidden="true" />
                      <span>Cerrar sesión</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Botón menú móvil */}
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            className="md:hidden inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[#E4E6E8] text-[#111315]"
            aria-label={mobileOpen ? 'Cerrar menú' : 'Abrir menú'}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Menú móvil desplegable */}
      {mobileOpen && (
        <div className="md:hidden bg-white border-b border-[#E4E6E8] shadow-lg px-4 py-4 space-y-2">
          <Link
            to="/"
            className="block rounded-lg px-3 py-3 text-base font-medium text-[#111315] hover:bg-[#F8F8F6]"
          >
            Subastas
          </Link>
          <Link
            to="/publicar"
            className="block rounded-lg px-3 py-3 text-base font-medium text-[#111315] hover:bg-[#F8F8F6]"
          >
            Publicar vehículo
          </Link>
          <Link
            to="/como-funciona"
            className="block rounded-lg px-3 py-3 text-base font-medium text-[#111315] hover:bg-[#F8F8F6]"
          >
            Cómo funciona
          </Link>
          {firebaseUser && (
            <Link
              to="/mi-cuenta"
              className="block rounded-lg px-3 py-3 text-base font-medium text-[#111315] hover:bg-[#F8F8F6]"
            >
              Mi cuenta
            </Link>
          )}
          {isAdmin && (
            <Link
              to="/admin"
              className="block rounded-lg px-3 py-3 text-base font-medium text-[#B91C1C] hover:bg-[#FEF2F2]"
            >
              Administración
            </Link>
          )}

          <div className="pt-3 border-t border-[#E4E6E8] space-y-2.5">
            <PWAInstallButton variant="block" />
            {!firebaseUser ? (
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  openAuthModal();
                }}
                className="w-full rounded-lg bg-[#111315] px-4 py-3 text-sm font-medium text-white"
              >
                Acceder o registrarse
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void logout()}
                className="w-full rounded-lg border border-[#D4D7DC] px-4 py-3 text-sm font-medium text-[#111315]"
              >
                Cerrar sesión ({userAccount?.displayName || firebaseUser.email})
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
};
