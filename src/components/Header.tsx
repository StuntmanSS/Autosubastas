import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronDown, LogOut, Menu, PlusCircle, Shield, User, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { PWAInstallButton } from './PWAComponents';

export const Header: React.FC = () => {
  const { firebaseUser, userAccount, isAdmin, isOwnerAdmin, isLocalPreview, openAuthModal, logout } =
    useAuth();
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
    `text-sm font-medium transition-colors whitespace-nowrap shrink-0 py-1 ${
      location.pathname === path
        ? 'text-[#0F1E36] border-b-2 border-[#C2410C]'
        : 'text-[#475569] hover:text-[#0F1E36]'
    }`;

  return (
    <header className="sticky top-0 z-40 h-16 bg-white/95 backdrop-blur-md border-b border-[#DCE3EC]">
      <div className="mx-auto flex h-full max-w-[1280px] items-center justify-between gap-6 px-4 sm:px-6 lg:px-8">
        {/* Marca */}
        <Link
          to="/"
          className="flex items-center gap-2.5 whitespace-nowrap shrink-0 group"
          aria-label="AutoSubastas — Inicio"
        >
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F1E36] text-white font-display text-sm font-bold tracking-tight group-hover:bg-[#1A2F50] transition-colors">
            AS
          </span>
          <span className="font-display text-xl font-semibold tracking-tight text-[#0F1E36]">
            AutoSubastas
          </span>
        </Link>

        {/* Navegación principal */}
        <nav aria-label="Navegación principal" className="hidden md:flex items-center gap-7">
          <Link to="/" className={navLinkClass('/')}>
            Subastas
          </Link>
          <Link to="/publicar" className={navLinkClass('/publicar')}>
            Publicar vehículo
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

        {/* Acciones de sesión */}
        <div className="flex items-center gap-2.5 shrink-0">
          {!firebaseUser ? (
            <button
              type="button"
              onClick={() => openAuthModal()}
              className="hidden md:inline-flex items-center justify-center rounded-lg bg-[#0F1E36] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1A2F50] transition-colors whitespace-nowrap shrink-0 min-h-[42px]"
            >
              Acceder
            </button>
          ) : (
            <div className="relative hidden md:block" ref={dropdownRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                className="inline-flex items-center gap-2 rounded-lg border border-[#DCE3EC] bg-white px-3.5 py-2 text-sm font-medium text-[#0F1E36] hover:bg-[#F4F6F9] transition-colors whitespace-nowrap shrink-0 min-h-[42px]"
                aria-expanded={menuOpen}
              >
                <span className="max-w-[140px] truncate">
                  {userAccount?.displayName || firebaseUser.displayName || 'Mi perfil'}
                </span>
                <ChevronDown className="h-4 w-4 text-[#64748B] shrink-0" aria-hidden="true" />
              </button>

              {menuOpen && (
                <div className="absolute right-0 mt-2 w-64 rounded-xl bg-white border border-[#DCE3EC] shadow-xl p-2 z-50">
                  <div className="px-3 py-2.5 border-b border-[#EDF1F7]">
                    <p className="text-xs font-semibold text-[#0F1E36] truncate">
                      {userAccount?.displayName || firebaseUser.displayName}
                    </p>
                    <p className="text-xs text-[#64748B] truncate">{firebaseUser.email}</p>
                    <p className="mt-1 text-[11px] font-semibold text-[#C2410C]">
                      {isLocalPreview
                        ? isAdmin
                          ? 'Administrador demo (solo lectura)'
                          : 'Usuario demo (solo lectura)'
                        : isOwnerAdmin
                          ? 'Administrador propietario'
                          : isAdmin
                            ? 'Administrador delegado'
                            : 'Usuario verificado'}
                    </p>
                  </div>

                  <div className="py-1">
                    <Link
                      to="/mi-cuenta"
                      className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-[#1E293B] hover:bg-[#F4F6F9]"
                    >
                      <User className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
                      <span>Mi cuenta</span>
                    </Link>
                    <Link
                      to="/publicar"
                      className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-[#1E293B] hover:bg-[#F4F6F9]"
                    >
                      <PlusCircle className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
                      <span>Publicar vehículo</span>
                    </Link>
                    {isAdmin && (
                      <Link
                        to="/admin"
                        className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-[#0F1E36] font-medium hover:bg-[#F4F6F9]"
                      >
                        <Shield className="h-4 w-4 text-[#C2410C]" aria-hidden="true" />
                        <span>Panel de administración</span>
                      </Link>
                    )}
                  </div>

                  <div className="px-2 py-1.5 border-t border-[#EDF1F7] space-y-1.5">
                    <PWAInstallButton variant="block" />
                    <button
                      type="button"
                      onClick={() => void logout()}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-[#475569] hover:bg-[#F4F6F9] hover:text-[#0F1E36]"
                    >
                      <LogOut className="h-4 w-4" aria-hidden="true" />
                      <span>Cerrar sesión</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Menú móvil (>= 44px táctil) */}
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            className="md:hidden inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[#DCE3EC] text-[#0F1E36] hover:bg-[#F4F6F9]"
            aria-label={mobileOpen ? 'Cerrar menú' : 'Abrir menú'}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Cajón móvil */}
      {mobileOpen && (
        <div className="md:hidden bg-white border-b border-[#DCE3EC] shadow-xl px-4 py-4 space-y-1.5">
          <Link
            to="/"
            className="block rounded-lg px-3.5 py-3 text-base font-medium text-[#0F1E36] hover:bg-[#F4F6F9] min-h-[44px]"
          >
            Subastas
          </Link>
          <Link
            to="/publicar"
            className="block rounded-lg px-3.5 py-3 text-base font-medium text-[#0F1E36] hover:bg-[#F4F6F9] min-h-[44px]"
          >
            Publicar vehículo
          </Link>
          <Link
            to="/como-funciona"
            className="block rounded-lg px-3.5 py-3 text-base font-medium text-[#0F1E36] hover:bg-[#F4F6F9] min-h-[44px]"
          >
            Cómo funciona
          </Link>
          {firebaseUser && (
            <Link
              to="/mi-cuenta"
              className="block rounded-lg px-3.5 py-3 text-base font-medium text-[#0F1E36] hover:bg-[#F4F6F9] min-h-[44px]"
            >
              Mi cuenta
            </Link>
          )}
          {isAdmin && (
            <Link
              to="/admin"
              className="block rounded-lg px-3.5 py-3 text-base font-semibold text-[#C2410C] hover:bg-[#FFF7ED] min-h-[44px]"
            >
              Administración
            </Link>
          )}

          <div className="pt-3 border-t border-[#EDF1F7] space-y-2.5">
            <PWAInstallButton variant="block" />
            {!firebaseUser ? (
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  openAuthModal();
                }}
                className="w-full rounded-lg bg-[#0F1E36] px-4 py-3 text-sm font-semibold text-white min-h-[46px]"
              >
                Acceder o registrarse
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void logout()}
                className="w-full rounded-lg border border-[#DCE3EC] px-4 py-3 text-sm font-medium text-[#0F1E36] min-h-[46px]"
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
