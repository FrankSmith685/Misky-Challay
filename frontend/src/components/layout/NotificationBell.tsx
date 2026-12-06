import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLayoutEffect } from 'react';
import {
  Badge,
  Box,
  Chip,
  Divider,
  Drawer,
  IconButton,
  ListItemIcon,
  Popover,
  Stack,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import {
  Bell,
  BellRing,
  CircleAlert,
  ChefHat,
  CreditCard,
  Gift,
  LockKeyhole,
  PackageCheck,
  SearchCheck,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { useConfirm } from '@components/ui/ConfirmDialog';
import toast from '@components/mui/MuiToast';
import { getApiErrorMessage } from '@services/api/client';
import { announceDataChanged, useLiveRefresh } from '@services/realtime';
import { formatDate } from '@lib/format';
import { notificationDestination } from '@lib/notificationDestination';
import { ROUTES } from '@constants/routes';
import { accountApi, type AccountNotification } from '@features/account/services/account.service';
import { notificationCategory, notificationCategoryLabel, type NotificationCategory } from '@features/account/notificationMeta';

const CATEGORY_ICONS: Record<NotificationCategory, LucideIcon> = {
  ORDER: PackageCheck,
  PRODUCTION: ChefHat,
  DELIVERY: Truck,
  PAYMENT: CreditCard,
  PLAN: Gift,
  COMPLAINT: SearchCheck,
  AVAILABILITY: BellRing,
  SECURITY: LockKeyhole,
  OTHER: Bell,
};
export const NotificationBell = ({ audience = 'CUSTOMER' }: { audience?: 'CUSTOMER' | 'STAFF' }) => {
  const navigate = useNavigate();
  const [items, setItems] = useState<AccountNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [readCount, setReadCount] = useState(0);
  const [page, setPage] = useState(1);
  const [newestId, setNewestId] = useState(0);
  const [pages, setPages] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const drawerPaperRef = useRef<HTMLDivElement | null>(null);
  const sequence = useRef(0);
  const readLock = useRef(false);
  const scrollBeforePopover = useRef<{ left: number; top: number } | null>(null);
  const [reading, setReading] = useState(false);
  const [clearing, setClearing] = useState(false);
  const confirm = useConfirm();
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'));

  useLayoutEffect(() => {
    if (!isMobile || !anchor) return;
    const paper = drawerPaperRef.current;
    if (!paper || paper.contains(document.activeElement)) return;
    paper.focus({ preventScroll: true });
  }, [anchor, isMobile]);

  const load = useCallback(async () => {
    const request = ++sequence.current;
    try {
      const result = await accountApi.notificationFeed(audience, page, 15);
      if (request !== sequence.current) return;
      setItems(result.items);
      setUnread(result.unreadCount);
      setReadCount(result.readCount);
      setPages(result.totalPages);
      setNewestId(result.newestId);
      setError(null);
    } catch (cause) {
      if (request === sequence.current) setError(getApiErrorMessage(cause));
    } finally {
      if (request === sequence.current) setLoading(false);
    }
  }, [audience, page]);

  useEffect(() => {
    setLoading(true);
    void load();
    const cancelPendingReads = () => { sequence.current++; };
    return cancelPendingReads;
  }, [load]);

  useLiveRefresh(['notifications'], load);

  const restorePageScroll = () => {
    const position = scrollBeforePopover.current;
    if (!position) return;
    window.scrollTo({ left: position.left, top: position.top, behavior: 'auto' });
  };

  const open = (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    scrollBeforePopover.current = { left: window.scrollX, top: window.scrollY };
    setAnchor(event.currentTarget);
    // El panel móvil bloquea el scroll de fondo; al cerrarlo conservamos la
    // posición original de la ficha para que el encabezado no provoque saltos.
    requestAnimationFrame(restorePageScroll);
    void load();
  };

  const close = () => {
    setAnchor(null);
  };

  const read = async (item?: AccountNotification) => {
    if (readLock.current || (!item && (!unread || !newestId))) return false;
    readLock.current = true;
    setReading(true);
    try {
      await accountApi.markNotificationsRead(item ? { ids: [item.id], audience } : { all: true, audience, throughId: newestId });
      announceDataChanged(['notifications']);
      await load();
      return true;
    } catch (cause) {
      setError(getApiErrorMessage(cause));
      return false;
    } finally {
      readLock.current = false;
      setReading(false);
    }
  };

  const clearRead = async () => {
    if (!readCount || clearing || reading) return;
    const answer = await confirm({
      title: '¿Limpiar notificaciones leídas?',
      message: `Se ocultarán ${readCount} ${readCount === 1 ? 'aviso leído' : 'avisos leídos'}. Tus pedidos y pagos seguirán disponibles en su historial.`,
      confirmLabel: 'Limpiar leídas',
      tone: 'danger',
    });
    if (!answer.confirmed) return;

    setClearing(true);
    try {
      const dismissedCount = await accountApi.clearReadNotifications(audience);
      announceDataChanged(['notifications']);
      toast.success(`${dismissedCount} ${dismissedCount === 1 ? 'notificación oculta' : 'notificaciones ocultas'}`);
      if (page === 1) await load();
      else setPage(1);
    } catch (cause) {
      toast.error(getApiErrorMessage(cause));
    } finally {
      setClearing(false);
    }
  };

  const notificationPanel = (
    <Box sx={{ display: 'flex', height: '100%', minHeight: 0, flexDirection: 'column' }}>
      <Box sx={{ flexShrink: 0, px: { xs: 1.5, sm: 2 }, pt: { xs: 1, sm: 1.75 }, pb: { xs: 1.25, sm: 1.75 }, bgcolor: 'background.paper' }}>
        <Box sx={{ display: { xs: 'block', sm: 'none' }, mx: 'auto', mb: 1, height: 4, width: 34, borderRadius: 999, bgcolor: 'divider' }} aria-hidden="true" />
        <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start', justifyContent: 'space-between' }}>
          <Stack direction="row" spacing={1.25} sx={{ minWidth: 0, flex: 1, alignItems: 'center' }}>
            <Box sx={{ display: 'grid', placeItems: 'center', width: 36, height: 36, flexShrink: 0, borderRadius: 'var(--radius-card)', bgcolor: 'var(--color-brand-50)', color: 'var(--color-brand-700)' }}>
              <BellRing size={19} />
            </Box>
            <Box sx={{ minWidth: 0 }}>
              <Typography sx={{ fontWeight: 850, lineHeight: 1.2 }}>Notificaciones</Typography>
              <Typography variant="caption" color="text.secondary" noWrap>{audience === 'STAFF' ? 'Avisos de tu trabajo y tus sucursales' : 'Pedidos, pagos y avisos de tu cuenta'}</Typography>
            </Box>
          </Stack>
          <Stack direction="row" spacing={.5} sx={{ flexShrink: 0, alignItems: 'center' }}>
            <Chip size="small" label={unread ? `${unread} sin leer` : 'Todo al día'} color={unread ? 'primary' : 'default'} sx={{ whiteSpace: 'nowrap' }} />
            <IconButton size="small" aria-label="Cerrar notificaciones" onClick={close} sx={{ display: { xs: 'inline-flex', sm: 'none' } }}>
              <X size={18} />
            </IconButton>
          </Stack>
        </Stack>
      </Box>

      <Divider />

      <Box sx={{ flex: '1 1 auto', maxHeight: { xs: 'none', sm: 390 }, minHeight: 0, overflowY: 'auto', p: { xs: .75, sm: 1 } }} aria-busy={loading || reading}>
        {loading && <Box sx={{ px: 1.5, py: 3, textAlign: 'center' }}><Typography variant="body2" color="text.secondary">Cargando avisos...</Typography></Box>}
        {error && (
          <Box sx={{ p: 1.5 }} role="alert">
            <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}><CircleAlert size={17} /><Typography variant="body2">{error}</Typography></Stack>
            <Button size="sm" variant="outline" onClick={() => void load()} className="mt-3">Reintentar</Button>
          </Box>
        )}
        {!loading && !items.length && !error && <Box sx={{ px: 1.5, py: 3, textAlign: 'center' }}><Bell size={22} className="mx-auto text-brand-600" /><Typography variant="body2" sx={{ mt: 1, fontWeight: 700 }}>No tienes actualizaciones todavía</Typography><Typography variant="caption" color="text.secondary">Te avisaremos cuando haya algo importante.</Typography></Box>}

        {items.map((item) => {
          const category = notificationCategory(item);
          const Icon = CATEGORY_ICONS[category];
          const destination = notificationDestination(item);
          const content = (
            <Stack direction="row" spacing={{ xs: 1, sm: 1.25 }} sx={{ width: '100%', alignItems: 'flex-start' }}>
              <ListItemIcon sx={{ minWidth: { xs: 28, sm: 32 }, mt: .25, color: item.readAt ? 'text.secondary' : 'primary.main' }}><Icon size={19} /></ListItemIcon>
              <Box sx={{ minWidth: 0, flex: 1, overflowWrap: 'anywhere' }}>
                <Stack direction="row" spacing={.75} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                  <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 750 }}>{notificationCategoryLabel[category]}</Typography>
                  {!item.readAt && <Box component="span" sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: 'primary.main' }} aria-label="No leída" />}
                </Stack>
                <Typography variant="body2" sx={{ mt: .25, fontWeight: item.readAt ? 550 : 800, lineHeight: 1.35 }}>{item.subject}</Typography>
                {item.body && <Typography variant="caption" component="p" sx={{ mt: .35, lineHeight: 1.45 }}>{item.body}</Typography>}
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: .55 }}>{formatDate(item.sentAt ?? item.createdAt)}</Typography>
              </Box>
            </Stack>
          );
          const sx = { display: 'flex', width: '100%', whiteSpace: 'normal', alignItems: 'flex-start', px: { xs: 1, sm: 1.25 }, py: { xs: 1, sm: 1.25 }, mb: .5, borderRadius: 'var(--radius-field)', bgcolor: item.readAt ? 'transparent' : 'var(--color-brand-50)', '&:hover': { bgcolor: item.readAt ? 'var(--color-surface-muted)' : 'var(--color-brand-100)' } } as const;
          return destination ? <Box key={item.id} component={Link} to={destination} aria-disabled={reading || undefined} onClick={async (event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            if (readLock.current) return;
            if (item.readAt || await read(item)) { close(); navigate(destination); }
          }} sx={sx}>{content}</Box> : <Box key={item.id} component="button" type="button" disabled={reading} onClick={() => { if (!item.readAt) void read(item); }} sx={{ ...sx, border: 0, textAlign: 'left', font: 'inherit', cursor: item.readAt ? 'default' : 'pointer' }}>{content}</Box>;
        })}
      </Box>

      <Divider />

      <Box sx={{ flexShrink: 0, p: { xs: 1.25, sm: 1.5 }, pb: { xs: 'calc(10px + env(safe-area-inset-bottom, 0px))', sm: 1.5 }, bgcolor: 'background.paper' }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: 'stretch', justifyContent: 'space-between' }}>
          {unread > 0 ? (
            <Button size="sm" variant="ghost" isLoading={reading} disabled={reading || clearing || loading || Boolean(error) || !newestId} onClick={() => void read()} sx={{ width: { xs: '100%', sm: 'auto' }, justifyContent: 'center' }}>Marcar todo como leído</Button>
          ) : readCount > 0 ? (
            <Button size="sm" variant="ghost" isLoading={clearing} disabled={reading || clearing || loading || Boolean(error)} onClick={() => void clearRead()} leftIcon={<Trash2 className="size-3.5" />} sx={{ width: { xs: '100%', sm: 'auto' }, justifyContent: 'center' }}>Limpiar leídas ({readCount})</Button>
          ) : <Box sx={{ display: { xs: 'none', sm: 'block' } }} />}
          <Button component={Link} to={audience === 'STAFF' ? ROUTES.adminNotifications : ROUTES.accountNotifications} size="sm" variant="outline" onClick={close} sx={{ width: { xs: '100%', sm: 'auto' }, justifyContent: 'center' }}>Ver todas</Button>
        </Stack>
        {pages > 1 && (
          <Stack component="nav" aria-label="Paginación de notificaciones" direction="row" spacing={1} sx={{ mt: 1, pt: 1, alignItems: 'center', justifyContent: 'space-between', borderTop: '1px solid', borderColor: 'divider' }}>
            <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Anterior</Button>
            <Typography variant="caption" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>{page}/{pages}</Typography>
            <Button size="sm" variant="ghost" disabled={page >= pages} onClick={() => setPage((value) => value + 1)}>Siguiente</Button>
          </Stack>
        )}
      </Box>
    </Box>
  );

  return (
    <>
      <IconButton aria-label={`Ver notificaciones${unread ? ` (${unread} ${unread === 1 ? 'nueva' : 'nuevas'})` : ''}`} aria-expanded={Boolean(anchor)} aria-haspopup="dialog" aria-controls={anchor ? 'notification-panel' : undefined} onClick={open} sx={{ width: 44, height: 44, overflow: 'visible' }}>
        <Badge badgeContent={unread} color="primary" max={99} sx={{ '& .MuiBadge-badge': { minWidth: 22, height: 22, px: '5px', border: '2px solid', borderColor: 'background.paper', boxSizing: 'border-box', fontSize: 11, fontWeight: 800, lineHeight: 1, whiteSpace: 'nowrap', overflowWrap: 'normal', wordBreak: 'normal', fontVariantNumeric: 'tabular-nums' } }}><Bell size={20} /></Badge>
      </IconButton>

      {isMobile ? (
        <Drawer
          anchor="bottom"
          open={Boolean(anchor)}
          onClose={close}
          ModalProps={{ keepMounted: true, disableRestoreFocus: true }}
          slotProps={{
            backdrop: { sx: { bgcolor: 'rgba(15,23,42,.38)' } },
            paper: { ref: drawerPaperRef, tabIndex: -1, id: 'notification-panel', role: 'dialog', 'aria-label': 'Notificaciones', sx: { height: 'min(82dvh, 680px)', maxHeight: 'calc(100dvh - 12px)', width: '100%', border: '1px solid var(--color-line)', borderBottom: 0, borderRadius: '20px 20px 0 0', boxShadow: 'var(--shadow-e5)', overflow: 'hidden' } },
          }}
        >
          {notificationPanel}
        </Drawer>
      ) : (
        <Popover
          anchorEl={anchor}
          open={Boolean(anchor)}
          onClose={close}
          // En escritorio no se bloquea el scroll para conservar la posición de la página.
          disableScrollLock
          anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
          transformOrigin={{ vertical: 'top', horizontal: 'right' }}
          slotProps={{ paper: { id: 'notification-panel', role: 'dialog', 'aria-label': 'Notificaciones', sx: { mt: 1, width: 'min(94vw, 420px)', maxHeight: 'calc(100dvh - 24px)', display: 'flex', flexDirection: 'column', overflow: 'hidden', border: '1px solid var(--color-line)', borderRadius: 'var(--radius-card)', boxShadow: 'var(--shadow-e3)' } } }}
        >
          {notificationPanel}
        </Popover>
      )}
    </>
  );
};
