import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useBlocker, useSearchParams } from 'react-router-dom';
import {
  Building2,
  FileCheck2,
  History,
  Mail,
  PlugZap,
  QrCode,
  ReceiptText,
  ShieldCheck,
} from 'lucide-react';
import { LoadError } from '@components/common/LoadError';
import toast from '@components/mui/MuiToast';
import { Badge, type BadgeVariant } from '@components/ui/Badge';
import { useConfirm } from '@components/ui/ConfirmDialog';
import { ResponsiveSectionNav } from '@components/ui/ResponsiveSectionNav';
import { AdminPageHeader } from '../components/AdminPageHeader';
import {
  CustomerPoliciesSettings,
  type PolicyEditorStatus,
} from '../components/CustomerPoliciesSettings';
import { BusinessCommunicationSettings } from '../components/businessSettings/BusinessCommunicationSettings';
import {
  settingsIndex,
  type SettingsBlock,
} from '../components/businessSettings/businessSettingsBlocks';
import { BusinessPaymentSettings } from '../components/businessSettings/BusinessPaymentSettings';
import { BusinessProfileSettings } from '../components/businessSettings/BusinessProfileSettings';
import { BusinessReceiptSettings } from '../components/businessSettings/BusinessReceiptSettings';
import {
  BusinessHistorySettings,
  BusinessIntegrationSettings,
} from '../components/businessSettings/BusinessSettingsMonitoring';
import { SettingsLoading } from '../components/businessSettings/SettingsEditorForm';
import {
  useBusinessCommunication,
  useBusinessPayments,
  useBusinessProfile,
  useBusinessReceipts,
} from '../hooks/useBusinessSettingsEditors';
import { useBusinessSettingsIndex } from '../hooks/useBusinessSettingsIndex';
import './BusinessSettingsPage.css';

const SECTIONS = {
  business: {
    label: 'Datos del negocio',
    icon: Building2,
    description: 'Identidad, contacto, redes sociales y reglas operativas.',
  },
  terms: {
    label: 'Términos y condiciones',
    icon: FileCheck2,
    description: 'Publica las condiciones de compra, suscripción y posventa.',
  },
  payments: {
    label: 'Yape y Plin',
    icon: QrCode,
    description: 'Gestiona las cuentas y los plazos para pagos por transferencia.',
  },
  receipts: {
    label: 'Tickets',
    icon: ReceiptText,
    description: 'Elige el modo de documentos y cómo se imprimen.',
  },
  communication: {
    label: 'Correo y avisos',
    icon: Mail,
    description: 'Configura el remitente, el servidor SMTP y los avisos del negocio.',
  },
  integrations: {
    label: 'Integraciones',
    icon: PlugZap,
    description: 'Consulta el estado operativo de los servicios conectados.',
  },
  history: {
    label: 'Historial',
    icon: History,
    description: 'Revisa los envíos y las versiones de los datos del negocio.',
  },
} as const;
type Section = keyof typeof SECTIONS;

const GROUPS = [
  { label: 'Negocio', items: ['business', 'terms'] },
  { label: 'Operación', items: ['payments', 'receipts', 'communication'] },
  { label: 'Seguimiento', items: ['integrations', 'history'] },
] as const;
const isSection = (value: string | null): value is Section =>
  value !== null && Object.hasOwn(SECTIONS, value);

interface PublishedStatus {
  label: string;
  variant: BadgeVariant;
}

function SettingsPanel({
  label,
  resource,
  children,
}: {
  label: string;
  resource: { data: unknown; loading: boolean; error: string; reload: () => void };
  children: ReactNode;
}) {
  if (resource.data) return children;
  if (resource.loading) return <SettingsLoading>Cargando {label.toLowerCase()}…</SettingsLoading>;
  return (
    <LoadError
      title={`No pudimos cargar ${label.toLowerCase()}`}
      message={resource.error}
      onRetry={resource.reload}
    />
  );
}

const BusinessSettingsPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get('tab');
  const active = isSection(requested) ? requested : 'business';
  const [visited, setVisited] = useState<ReadonlySet<Section>>(() => new Set([active]));
  const [policyStatus, setPolicyStatus] = useState<PolicyEditorStatus>({
    dirty: false,
    busy: false,
  });
  const confirm = useConfirm();
  const heading = useRef<HTMLHeadingElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const previousSection = useRef(active);
  const navigationPrompt = useRef(false);
  const hasVisited = (section: Section) => active === section || visited.has(section);

  const business = useBusinessProfile();
  const payments = useBusinessPayments();
  const communication = useBusinessCommunication();
  const receipts = useBusinessReceipts(hasVisited('receipts'));

  useEffect(() => {
    setVisited((current) => (current.has(active) ? current : new Set([...current, active])));
    if (previousSection.current !== active) {
      const title = heading.current;
      const navigation = toolbar.current;
      const target = navigation?.getClientRects().length ? navigation : title;
      if (target && target.getBoundingClientRect().top < 96)
        target.scrollIntoView({ block: 'start', behavior: 'instant' });
      // El selector mantiene el foco al cerrar su menú en pantallas estrechas.
      if (document.activeElement?.closest('[data-ui-section-nav-menu]'))
        title?.focus({ preventScroll: true });
      previousSection.current = active;
    }
  }, [active]);

  const pending: Partial<Record<Section, boolean>> = {
    business: business.dirty,
    terms: policyStatus.dirty,
    payments: payments.dirty,
    receipts: receipts.dirty,
    communication: communication.dirty,
  };
  const hasPending = Object.values(pending).some(Boolean);
  const saving =
    business.saving ||
    payments.saving ||
    communication.saving ||
    receipts.saving ||
    policyStatus.busy;
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      currentLocation.pathname !== nextLocation.pathname && (hasPending || saving),
  );
  useEffect(() => {
    if (blocker.state !== 'blocked' || navigationPrompt.current) return;
    if (saving) {
      toast('Espera a que termine el guardado.');
      blocker.reset();
      return;
    }
    navigationPrompt.current = true;
    const { proceed, reset } = blocker;
    void confirm({
      title: 'Salir sin guardar',
      message: 'Los cambios pendientes de esta configuración se perderán al salir de la vista.',
      confirmLabel: 'Salir y descartar',
      cancelLabel: 'Seguir editando',
      tone: 'danger',
    })
      .then(({ confirmed }) => {
        if (confirmed) proceed();
        else reset();
      })
      .finally(() => {
        navigationPrompt.current = false;
      });
  }, [blocker, confirm, saving]);
  useEffect(() => {
    if (!hasPending && !saving) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasPending, saving]);

  const tabParams = (section: Section) => {
    const params = new URLSearchParams(searchParams);
    params.set('tab', section);
    return params;
  };

  const paymentAccounts = payments.data?.localPayments;
  const deliveryMode = communication.data?.communication.deliveryMode;
  const published: Partial<Record<Section, PublishedStatus>> = {};
  if (business.data)
    published.business = business.data.isConfigured
      ? { label: 'Datos publicados', variant: 'success' }
      : { label: 'Pendiente de publicar', variant: 'warning' };
  if (paymentAccounts)
    published.payments =
      paymentAccounts.yapeEnabled || paymentAccounts.plinEnabled
        ? {
            label:
              paymentAccounts.yapeEnabled && paymentAccounts.plinEnabled
                ? 'Ambos activos'
                : paymentAccounts.yapeEnabled
                  ? 'Yape activo'
                  : 'Plin activo',
            variant: 'success',
          }
        : { label: 'Pagos desactivados', variant: 'neutral' };
  if (deliveryMode)
    published.communication = {
      label:
        deliveryMode === 'smtp'
          ? 'SMTP activo'
          : deliveryMode === 'console'
            ? 'Modo desarrollo'
            : 'SMTP pendiente',
      variant: deliveryMode === 'smtp' ? 'success' : 'warning',
    };
  const section = SECTIONS[active];
  const sectionStatus = published[active];
  const SectionIcon = section.icon;
  const indexBySection: Partial<Record<Section, readonly SettingsBlock[]>> = {
    business: business.data ? settingsIndex.business : undefined,
    payments: payments.data ? settingsIndex.payments : undefined,
    receipts: receipts.data ? settingsIndex.receipts : undefined,
    communication: communication.data ? settingsIndex.communication : undefined,
    history: settingsIndex.history,
  };
  const blocks = indexBySection[active];
  const { currentBlock, visitBlock } = useBusinessSettingsIndex(blocks);

  return (
    <div
      data-business-settings
      data-ui-field-layout="stacked"
      className="w-full min-w-0"
    >
      <AdminPageHeader
        className="business-settings-title mb-4 px-4 py-3"
        eyebrow="Configuración del negocio"
        title="Negocio y comunicaciones"
        icon={ShieldCheck}
      />

      <ResponsiveSectionNav
        variant="sidebar"
        label="Sección de configuración"
        navigationLabel="Secciones de configuración"
        value={active}
        toolbarRef={toolbar}
        groups={GROUPS.map(({ label, items }) => ({
          label,
          items: items.map((value) => ({
            value,
            label: SECTIONS[value].label,
            icon: SECTIONS[value].icon,
            to: `?${tabParams(value)}`,
            status: published[value],
            pending: pending[value],
          })),
        }))}
        index={blocks ? { blocks, current: currentBlock, onVisit: visitBlock } : undefined}
        onChange={(value) => {
          if (isSection(value)) setSearchParams(tabParams(value));
        }}
      >
        <section
          id="business-settings-panel"
          aria-labelledby="business-settings-heading"
          className="business-settings-panel grid min-w-0 gap-4"
        >
          <div className="business-settings-summary flex min-w-0 items-start gap-3 rounded-card border border-line bg-surface px-4 py-3 @min-[600px]:items-center @min-[600px]:px-5">
            <span className="business-settings-summary-icon grid size-8 shrink-0 place-items-center rounded-field bg-brand-50 text-brand-700">
              <SectionIcon aria-hidden="true" className="size-4" />
            </span>
            <div className="business-settings-summary-content min-w-0">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <h2
                  id="business-settings-heading"
                  ref={heading}
                  tabIndex={-1}
                  className="text-[18px] font-extrabold leading-snug text-ink"
                >
                  {section.label}
                </h2>
                {sectionStatus && (
                  <Badge variant={sectionStatus.variant}>{sectionStatus.label}</Badge>
                )}
              </div>
              <p className="mt-1 text-[13px] leading-5 text-ink-muted">{section.description}</p>
            </div>
          </div>

          {hasVisited('business') && (
            <div hidden={active !== 'business'}>
              <SettingsPanel label="los datos del negocio" resource={business}>
                <BusinessProfileSettings editor={business} />
              </SettingsPanel>
            </div>
          )}
          {hasVisited('terms') && (
            <div hidden={active !== 'terms'}>
              <CustomerPoliciesSettings onStatusChange={setPolicyStatus} />
            </div>
          )}
          {hasVisited('payments') && (
            <div hidden={active !== 'payments'}>
              <SettingsPanel label="los pagos móviles" resource={payments}>
                <BusinessPaymentSettings editor={payments} />
              </SettingsPanel>
            </div>
          )}
          {hasVisited('receipts') && (
            <div hidden={active !== 'receipts'}>
              <SettingsPanel label="los tickets" resource={receipts}>
                <BusinessReceiptSettings editor={receipts} />
              </SettingsPanel>
            </div>
          )}
          {hasVisited('communication') && (
            <div hidden={active !== 'communication'}>
              <SettingsPanel label="el correo y los avisos" resource={communication}>
                <BusinessCommunicationSettings
                  editor={communication}
                  businessEmail={business.data?.business.email}
                />
              </SettingsPanel>
            </div>
          )}
          {hasVisited('integrations') && (
            <div hidden={active !== 'integrations'}>
              <BusinessIntegrationSettings />
            </div>
          )}
          {hasVisited('history') && (
            <div hidden={active !== 'history'}>
              <BusinessHistorySettings business={business} />
            </div>
          )}
        </section>
      </ResponsiveSectionNav>
    </div>
  );
};

export default BusinessSettingsPage;
