import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from '@components/ui/Button';

interface CoverageMapErrorBoundaryProps {
  children: ReactNode;
  fallbackDescription?: string;
}

interface CoverageMapErrorBoundaryState {
  hasError: boolean;
  message: string;
  retryKey: number;
}

/** Evita que un dato geográfico corrupto derribe toda la página de compra. */
export class CoverageMapErrorBoundary extends Component<
  CoverageMapErrorBoundaryProps,
  CoverageMapErrorBoundaryState
> {
  state: CoverageMapErrorBoundaryState = { hasError: false, message: '', retryKey: 0 };

  static getDerivedStateFromError(error: unknown): CoverageMapErrorBoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'Error desconocido al inicializar el mapa.',
      retryKey: 0,
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('No se pudo renderizar el mapa de cobertura.', error, info.componentStack);
  }

  retry = () => {
    this.setState((state) => ({ hasError: false, message: '', retryKey: state.retryKey + 1 }));
  };

  render() {
    if (this.state.hasError) {
      return (
        <div role="alert" className="grid gap-3 rounded-card border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-extrabold">No pudimos cargar el mapa</p>
          <p className="text-xs leading-5">
            {this.props.fallbackDescription ?? 'La zona y la dirección siguen guardadas. Puedes reintentar el mapa o continuar más tarde.'}
          </p>
          {this.state.message && (
            <p className="break-words rounded-field bg-white/70 px-2.5 py-2 font-mono text-[11px] leading-4 text-amber-900/80">
              Detalle: {this.state.message}
            </p>
          )}
          <Button type="button" variant="outline" size="sm" onClick={this.retry}>
            Reintentar mapa
          </Button>
        </div>
      );
    }

    return <div key={this.state.retryKey}>{this.props.children}</div>;
  }
}
