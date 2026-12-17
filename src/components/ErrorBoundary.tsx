import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Se ha producido un error inesperado.',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('Error capturado en ErrorBoundary:', error);
  }

  render() {
    if (this.state.hasError) {
      let friendly = 'No se ha podido completar la operación solicitada.';
      if (this.state.message.includes('Missing or insufficient permissions')) {
        friendly = 'No tienes permisos suficientes para acceder a este recurso.';
      } else if (this.state.message.includes('Quota exceeded')) {
        friendly = 'Se ha alcanzado temporalmente el límite diario de operaciones de la base de datos.';
      }

      return (
        <div className="min-h-screen bg-[#F8F8F6] flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-xl bg-white border border-[#E4E6E8] p-8">
            <h1 className="font-display text-2xl font-semibold text-[#111315]">
              Ha ocurrido un problema
            </h1>
            <p className="mt-3 text-sm text-[#555D66] leading-relaxed">{friendly}</p>
            <div className="mt-6 flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, message: '' });
                  window.location.href = '/';
                }}
                className="rounded-lg bg-[#111315] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#272B30] transition-colors"
              >
                Volver al catálogo
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-lg border border-[#D4D7DC] px-4 py-2.5 text-sm font-medium text-[#111315] hover:bg-[#F3F4F6] transition-colors"
              >
                Recargar
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
