import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, CreditCard, ShieldCheck } from 'lucide-react';
import { Card, CardDescription, CardTitle } from '@components/ui/Card';
import { Button } from '@components/ui/Button';
import { ModuleLoader } from '@components/common/PageLoader';
import { formatCurrency } from '@lib/format';
import { getApiErrorMessage } from '@services/api/client';
import { useOnlinePaymentSettings } from '@services/businessInfo';
import { useAppSelector } from '@app/hooks';
import { ROUTES } from '@constants/routes';
import toast from '@components/mui/MuiToast';
import { checkoutApi, saveGuestOrderToken } from '../services/checkout.service';
import type { OrderWithPayment } from '../types';

interface CulqiToken { id: string }
interface CulqiOrder { id: string }
interface CulqiError { user_message?: string; merchant_message?: string; message?: string }
interface CulqiAuthentication3DS {
  eci: string;
  xid: string;
  cavv: string;
  protocolVersion: string;
  directoryServerTransactionId?: string;
}
interface CulqiCheckoutInstance {
  open: () => void;
  close?: () => void;
  closeCheckout?: () => void;
  culqi?: () => void;
  token?: CulqiToken;
  order?: CulqiOrder;
  error?: CulqiError;
}
interface Culqi3DSApi {
  publicKey?: string;
  settings?: Record<string, unknown>;
  options?: Record<string, unknown>;
  generateDevice?: () => Promise<string>;
  initAuthentication: (tokenId: string) => void;
  reset?: () => void;
}

declare global {
  interface Window {
    CulqiCheckout?: new (publicKey: string, config: Record<string, unknown>) => CulqiCheckoutInstance;
    Culqi3DS?: Culqi3DSApi;
  }
}

const CULQI_SCRIPT = 'https://js.culqi.com/checkout-js';
const CULQI_3DS_SCRIPT = 'https://3ds.culqi.com';

const loadCulqiScript = (): Promise<void> => new Promise((resolve, reject) => {
  if (window.CulqiCheckout) { resolve(); return; }
  const existing = document.querySelector<HTMLScriptElement>(`script[src="${CULQI_SCRIPT}"]`);
  if (existing) {
    existing.addEventListener('load', () => resolve(), { once: true });
    existing.addEventListener('error', () => reject(new Error('No se pudo cargar Culqi Checkout')), { once: true });
    return;
  }
  const script = document.createElement('script');
  script.src = CULQI_SCRIPT;
  script.async = true;
  script.onload = () => resolve();
  script.onerror = () => reject(new Error('No se pudo cargar Culqi Checkout'));
  document.head.appendChild(script);
});

const loadCulqi3DSScript = (): Promise<void> => new Promise((resolve, reject) => {
  if (window.Culqi3DS) { resolve(); return; }
  const existing = document.querySelector<HTMLScriptElement>(`script[src="${CULQI_3DS_SCRIPT}"]`);
  if (existing) {
    existing.addEventListener('load', () => resolve(), { once: true });
    existing.addEventListener('error', () => reject(new Error('No se pudo cargar Culqi 3DS')), { once: true });
    return;
  }
  const script = document.createElement('script');
  script.src = CULQI_3DS_SCRIPT;
  script.async = true;
  script.onload = () => resolve();
  script.onerror = () => reject(new Error('No se pudo cargar Culqi 3DS'));
  document.head.appendChild(script);
});

/** Precarga las librerías mientras el cliente completa sus datos del checkout. */
export const preloadCulqiScripts = (): Promise<void> =>
  Promise.all([loadCulqiScript(), loadCulqi3DSScript()]).then(() => undefined);

interface CulqiCheckoutPageProps {
  /** Se usa desde el checkout principal para abrir Culqi sin cambiar de ruta. */
  embeddedOrderNumber?: string;
}

const CulqiCheckoutPage = ({ embeddedOrderNumber }: CulqiCheckoutPageProps = {}) => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const embedded = Boolean(embeddedOrderNumber);
  const orderNumber = embeddedOrderNumber ?? params.get('pedido');
  const orderStatusUrl = orderNumber ? `${ROUTES.checkoutSuccess}?pedido=${encodeURIComponent(orderNumber)}` : ROUTES.cart;
  const pendingPaymentUrl = orderNumber ? `${orderStatusUrl}&pago=cancelado` : orderStatusUrl;
  const leavePayment = useCallback(() => {
    navigate(pendingPaymentUrl, { replace: true });
  }, [navigate, pendingPaymentUrl]);
  const guestToken = embedded ? null : params.get('token');
  const openImmediately = embedded || params.get('abrir') === '1';
  const publicKey = useOnlinePaymentSettings().culqiPublicKey;
  const user = useAppSelector((state) => state.auth.user);
  const [data, setData] = useState<OrderWithPayment | null>(null);
  useEffect(() => {
    if (orderNumber && guestToken) saveGuestOrderToken(orderNumber, guestToken);
  }, [guestToken, orderNumber]);
  // Culqi publica un correo fijo para sus tarjetas de integración, incluido el
  // caso 3DS. En producción se conserva el correo real del cliente.
  const culqiCardEmail = publicKey?.startsWith('pk_test_')
    ? 'review@culqi.com'
    : user?.email ?? data?.order.contactEmail ?? undefined;
  const [loading, setLoading] = useState(true);
  const [scriptReady, setScriptReady] = useState(Boolean(window.CulqiCheckout));
  const [threeDSReady, setThreeDSReady] = useState(Boolean(window.Culqi3DS));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [automaticOpenStarted, setAutomaticOpenStarted] = useState(false);
  const [showAutomaticOpenFallback, setShowAutomaticOpenFallback] = useState(false);
  const automaticOpenRef = useRef(false);
  const canPay = data?.payment?.provider === 'culqi'
    && data.payment.status === 'PENDING'
    && (data.order.status === 'PENDING_PAYMENT'
      || (data.payment.stage === 'BALANCE' && !data.order.balancePaidAt && !['CANCELLED', 'REFUNDED', 'DELIVERED'].includes(data.order.status)));

  useEffect(() => {
    if (!orderNumber) { setLoading(false); return; }
    let active = true;
    void checkoutApi.getOrder(orderNumber)
      .then((result) => { if (active) setData(result); })
      .catch((reason) => { if (active) setError(getApiErrorMessage(reason)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [orderNumber]);

  useEffect(() => {
    if (!publicKey) return;
    let active = true;
    void Promise.all([loadCulqiScript(), loadCulqi3DSScript()])
      .then(() => { if (active) { setScriptReady(true); setThreeDSReady(true); } })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : 'No se pudo cargar Culqi'); });
    return () => { active = false; };
  }, [publicKey]);

  // Culqi se abre automáticamente después de crear un pedido. Si el navegador
  // bloquea esa apertura programática, mostramos el botón manual como respaldo,
  // pero no interrumpimos el flujo normal con la tarjeta de "Pago seguro".
  useEffect(() => {
    if (!openImmediately || !automaticOpenStarted) return;
    const timeout = window.setTimeout(() => setShowAutomaticOpenFallback(true), 4000);
    return () => window.clearTimeout(timeout);
  }, [automaticOpenStarted, openImmediately]);

  const authenticate3DS = useCallback((sourceId: string, amount: number, email: string): Promise<CulqiAuthentication3DS> => new Promise((resolve, reject) => {
    const threeDS = window.Culqi3DS;
    if (!threeDS) { reject(new Error('No se pudo cargar la autenticacion 3DS de Culqi')); return; }

    threeDS.publicKey = publicKey ?? undefined;
    threeDS.settings = {
      charge: {
        totalAmount: Math.round(amount * 100),
        currency: data?.order.currency ?? 'PEN',
        returnUrl: window.location.href,
      },
      card: { email },
    };
    threeDS.options = { showModal: true, showLoading: true, showIcon: true };

    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      window.clearTimeout(timeout);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const response = event.data as { loading?: boolean; parameters3DS?: CulqiAuthentication3DS; error?: string } | undefined;
      if (!response || response.loading) return;
      // Culqi3DS publica un evento intermedio con loading=false y sin error
      // mientras monta el desafío. El resultado final llega después con
      // parameters3DS o con error.
      if (!response.parameters3DS && !response.error) return;
      cleanup();
      threeDS.reset?.();
      if (response.parameters3DS) resolve(response.parameters3DS);
      else reject(new Error(response.error ?? 'No se pudo autenticar la transaccion con Culqi'));
    };
    const timeout = window.setTimeout(() => {
      cleanup();
      threeDS.reset?.();
      reject(new Error('La autenticacion 3DS no termino a tiempo'));
    }, 120_000);
    window.addEventListener('message', onMessage);
    try {
      threeDS.initAuthentication(sourceId);
    } catch (reason) {
      cleanup();
      threeDS.reset?.();
      reject(reason instanceof Error ? reason : new Error('No se pudo iniciar la autenticacion 3DS'));
    }
  }), [data?.order.currency, publicKey]);

  const openCheckout = useCallback(() => {
    if (!data?.payment || !publicKey || !window.CulqiCheckout || !window.Culqi3DS || !orderNumber) return;
    setAutomaticOpenStarted(true);
    setShowAutomaticOpenFallback(false);
    setError(null);
    const instance = new window.CulqiCheckout(publicKey, {
      settings: {
        title: 'Misky Challay',
        currency: data.order.currency,
        amount: Math.round(Number(data.payment.amount) * 100),
      },
      client: {
        email: culqiCardEmail,
        firstName: user?.firstName,
        lastName: user?.lastName,
      },
      options: {
        lang: 'es',
        installments: true,
        modal: true,
        paymentMethods: {
          tarjeta: true,
          yape: true,
          billetera: false,
          bancaMovil: false,
          agente: false,
          cuotealo: false,
        },
      },
    });
    let handledResult = false;
    instance.closeCheckout = () => {
      if (handledResult) return;
      handledResult = true;
      leavePayment();
    };
    instance.culqi = () => {
      if (handledResult) return;
      const sourceId = instance.token?.id;
      if (sourceId) {
        handledResult = true;
        instance.close?.();
        setBusy(true);
        void (async () => {
          // Culqi3DS necesita conocer la llave pública antes de generar el
          // device fingerprint; si se llama antes devuelve undefined.
          window.Culqi3DS!.publicKey = publicKey;
          const deviceFingerprintId = await window.Culqi3DS!.generateDevice?.();
          if (!deviceFingerprintId) throw new Error('No se pudo preparar la autenticacion 3DS de Culqi');
          const firstCharge = await checkoutApi.chargeCulqi(orderNumber, data.payment!.id, sourceId, { deviceFingerprintId });
          if (firstCharge.requires3DS) {
            const authentication3DS = await authenticate3DS(
              sourceId,
              Number(data.payment!.amount),
              culqiCardEmail ?? 'review@culqi.com',
            );
            const finalCharge = await checkoutApi.chargeCulqi(orderNumber, data.payment!.id, sourceId, {
              deviceFingerprintId,
              authentication3DS,
            });
            if (finalCharge.requires3DS) throw new Error('Culqi no pudo completar la autenticacion 3DS');
          }
          navigate(orderStatusUrl, { replace: true });
        })()
          .catch((reason) => {
            setBusy(false);
            toast.error(getApiErrorMessage(reason));
          });
        return;
      }
      if (instance.order?.id) {
        handledResult = true;
        instance.close?.();
        navigate(orderStatusUrl, { replace: true });
        return;
      }
      const message = instance.error?.user_message ?? instance.error?.merchant_message ?? instance.error?.message;
      if (message) toast.error(message);
    };
    instance.open();
  }, [authenticate3DS, culqiCardEmail, data, leavePayment, navigate, orderNumber, orderStatusUrl, publicKey, user]);

  useEffect(() => {
    if (!openImmediately || automaticOpenRef.current || loading || !canPay || !orderNumber || !publicKey || !scriptReady || !threeDSReady) return;
    automaticOpenRef.current = true;
    openCheckout();
  }, [canPay, loading, openCheckout, openImmediately, orderNumber, publicKey, scriptReady, threeDSReady]);

  useEffect(() => {
    if (loading || !data || !orderNumber) return;
    // Un intento vencido o fallido no puede volver a cobrar el mismo pago.
    // Llevamos al resumen para que el cliente use "Intentar el pago de nuevo"
    // y el backend cree un intento vigente.
    if (!canPay) {
      navigate(orderStatusUrl, { replace: true });
    }
  }, [canPay, data, loading, navigate, orderNumber, orderStatusUrl]);

  const embeddedShell = 'fixed inset-0 z-[80] overflow-auto bg-white/90 px-4 py-8 backdrop-blur-sm';
  const embeddedLoader = (message: string) => (
    <div className={embeddedShell}>
      <ModuleLoader message={message} />
    </div>
  );

  if (loading) return embedded ? embeddedLoader('Preparando tu pago seguro…') : <ModuleLoader message="Preparando tu pago seguro…" />;
  if (!orderNumber || error || !data?.order || !data.payment) {
    return (
      <div className={embedded ? embeddedShell : 'mx-auto max-w-lg px-4 py-12'}>
        <Card className="text-center">
          <AlertCircle className="mx-auto size-12 text-amber-500" />
          <CardTitle className="mt-4">No pudimos preparar el pago</CardTitle>
          <CardDescription className="mt-2">{error ?? 'El enlace de pago no es valido o ya no esta disponible.'}</CardDescription>
          <Button onClick={leavePayment} variant="outline" className="mt-6" leftIcon={<ArrowLeft className="size-4" />}>
            Volver al pedido
          </Button>
        </Card>
      </div>
    );
  }

  if (!canPay) {
    return embedded ? embeddedLoader('Actualizando el estado de tu pedido…') : <ModuleLoader message="Actualizando el estado de tu pedido…" />;
  }

  if (busy) {
    return embedded ? embeddedLoader('Validando tu pago…') : <ModuleLoader message="Validando tu pago…" />;
  }

  if (openImmediately && publicKey && !error && !showAutomaticOpenFallback) {
    return embedded ? embeddedLoader('Abriendo el pago seguro con Culqi…') : <ModuleLoader message="Abriendo el pago seguro con Culqi…" />;
  }

  return (
    <div className={embedded ? embeddedShell : 'mx-auto max-w-lg px-4 pb-10 pt-6 sm:py-16'}>
      <Card>
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-brand-600 p-3 text-white"><CreditCard className="size-6" /></div>
          <div className="min-w-0 flex-1">
            <CardTitle>Pago seguro</CardTitle>
            <CardDescription className="mt-1">Pedido {data.order.orderNumber}</CardDescription>
          </div>
        </div>
        <div className="mt-6 rounded-card border border-line bg-surface-muted p-4">
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="text-ink-muted">Total a pagar</span>
            <strong className="text-xl text-brand-700">{formatCurrency(Number(data.payment.amount))}</strong>
          </div>
        </div>
        <div className="mt-5 flex items-start gap-3 rounded-card bg-brand-50 px-4 py-3 text-sm text-brand-900">
          <ShieldCheck className="mt-0.5 size-5 shrink-0" />
          <p>Tus datos de tarjeta se introducen directamente en Culqi y no pasan por nuestros servidores.</p>
        </div>
        {!publicKey ? (
          <p className="mt-6 rounded-card border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">La llave publica de Culqi aun no esta configurada en este entorno.</p>
        ) : (
          <Button size="lg" className="mt-6 w-full" isLoading={!scriptReady || !threeDSReady} onClick={openCheckout} leftIcon={<CreditCard className="size-4" />}>
            {scriptReady && threeDSReady ? 'Continuar con Culqi' : 'Cargando pago seguro…'}
          </Button>
        )}
        <Button onClick={leavePayment} variant="outline" className="mt-3 w-full">
          Volver
        </Button>
      </Card>
    </div>
  );
};

export default CulqiCheckoutPage;
