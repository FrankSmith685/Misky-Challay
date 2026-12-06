import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type TouchEvent } from 'react';
import Box from '@mui/material/Box';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import { LayoutPanelTop, X, type LucideIcon } from 'lucide-react';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  maxWidth?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  icon?: LucideIcon;
  eyebrow?: string;
  actions?: ReactNode;
  /** Cambia la lectura visual del encabezado sin obligar a cada pantalla a
   * reconstruir el dialogo. `danger` se reserva para acciones destructivas. */
  tone?: 'brand' | 'danger' | 'neutral';
  /** Foto, mini resumen o estado que ayuda a reconocer el elemento antes de
   * editarlo. En movil baja debajo del titulo para no comprimir el texto. */
  headerAside?: ReactNode;
  /**
   * Ignora el clic en el fondo. Por defecto `false` para no cambiarle el
   * comportamiento a nadie: se activa donde el modal contiene un formulario
   * largo, porque ahi un toque fuera se lleva quince campos sin preguntar.
   * La tecla Escape y la X siguen cerrando: bloquear tambien la salida por
   * teclado dejaria el dialogo sin escape accesible.
   */
  disableBackdropClose?: boolean;
  /**
   * Punto a partir del cual el dialogo pasa a ocupar toda la pantalla.
   * Los formularios largos pueden usar `md` para aprovechar mejor el ancho
   * de una tablet sin comprimir sus campos dentro de una tarjeta estrecha.
   */
  fullScreenAt?: 'sm' | 'md';
  /** Los formularios con secciones propias no necesitan otro panel interior. */
  contentLayout?: 'panel' | 'sections';
  density?: 'default' | 'compact';
  /** Ficha extensa con dirección propia, navegación y acciones persistentes. */
  workspace?: boolean;
  /** Renderiza la misma ficha dentro del flujo de la página. */
  inline?: boolean;
  mobileSurface?: boolean;
}

/* En pantalla completa el último elemento aterriza justo sobre el indicador de
 * inicio del iPhone. `max()` deja el relleno normal donde no hay recorte y lo
 * sustituye por el del sistema donde lo hay. Requiere `viewport-fit=cover` en
 * el <meta viewport>. */
const SAFE_BOTTOM = 'max(20px, env(safe-area-inset-bottom, 0px))';
const SAFE_BOTTOM_PLUS = 'calc(20px + env(safe-area-inset-bottom, 0px))';

/** Diálogo personalizado con foco, teclado, portal y bloqueo de scroll provistos por MUI. */
export const Modal = ({
  isOpen,
  onClose,
  title,
  description,
  children,
  maxWidth = 'sm',
  icon: Icon = LayoutPanelTop,
  eyebrow,
  actions,
  tone = 'brand',
  headerAside,
  disableBackdropClose = false,
  fullScreenAt = 'sm',
  contentLayout = 'panel',
  density = 'default',
  workspace = false,
  inline = false,
  mobileSurface = false,
}: ModalProps) => {
  const theme = useTheme();
  const compactScreen = useMediaQuery(theme.breakpoints.down(fullScreenAt));
  const fullScreen = workspace || compactScreen;
  const compact = density === 'compact';
  const [visibleViewport, setVisibleViewport] = useState<{ top: number; height: number } | null>(null);
  const generatedId = useId().replace(/:/g, '');
  const titleId = `app-dialog-title-${generatedId}`;
  const descriptionId = `app-dialog-description-${generatedId}`;
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const paperRef = useRef<HTMLDivElement | null>(null);
  const inlineContainerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const toneStyles = {
    brand: {
      background: 'linear-gradient(135deg, var(--color-brand-50), var(--color-surface-muted) 65%, var(--color-accent-50))',
      iconBg: 'primary.main',
      iconColor: 'primary.contrastText',
      accent: 'linear-gradient(90deg, var(--color-brand-700), var(--color-brand-400), var(--color-accent-400))',
    },
    danger: {
      background: 'linear-gradient(135deg, rgba(254,242,242,.98) 0%, rgba(255,255,255,.98) 62%, rgba(255,247,237,.92) 100%)',
      iconBg: 'error.main',
      iconColor: 'error.contrastText',
      accent: 'linear-gradient(90deg, #b91c1c, #ef4444, #fb923c)',
    },
    neutral: {
      background: 'linear-gradient(135deg, var(--color-surface-muted), var(--color-surface))',
      iconBg: 'text.primary',
      iconColor: 'background.paper',
      accent: 'linear-gradient(90deg, var(--color-ink), var(--color-brand-600), var(--color-accent-400))',
    },
  }[tone];

  /* MUI informa del MOTIVO del cierre y aqui se descartaba: `onClose` iba directo
   * al Dialog, asi que un clic fuera pesaba lo mismo que pulsar Cancelar. */
  const handleClose = (_event: unknown, reason: 'backdropClick' | 'escapeKeyDown') => {
    if (disableBackdropClose && reason === 'backdropClick') return;
    onClose();
  };

  /* MUI oculta #root con aria-hidden antes de que su focus trap ejecute el
   * autoFocus. En Chrome eso deja durante un frame al boton que abrio el modal
   * dentro de un arbol oculto y genera la alerta de accesibilidad. El paper ya
   * tiene tabindex=-1, por lo que es un destino seguro para ese primer foco. */
  useLayoutEffect(() => {
    if (!isOpen || inline) return;
    const paper = paperRef.current;
    if (!paper || paper.contains(document.activeElement)) return;
    paper.focus({ preventScroll: true });
  }, [inline, isOpen]);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!compact || !fullScreen || !isOpen || inline || mobileSurface || !viewport) return;
    const fitViewport = () => {
      if (viewport.scale !== 1) return;
      const top = Math.round(viewport.offsetTop);
      const height = Math.round(viewport.height);
      setVisibleViewport((previous) =>
        previous?.top === top && previous.height === height ? previous : { top, height },
      );
    };
    fitViewport();
    viewport.addEventListener('resize', fitViewport);
    viewport.addEventListener('scroll', fitViewport);
    return () => {
      viewport.removeEventListener('resize', fitViewport);
      viewport.removeEventListener('scroll', fitViewport);
    };
  }, [compact, fullScreen, inline, isOpen, mobileSurface]);

  const fittedViewport = compact && fullScreen && !inline && !mobileSurface ? visibleViewport : null;

  useLayoutEffect(() => {
    if (!fittedViewport) return;
    const content = contentRef.current;
    const field = document.activeElement;
    if (!(field instanceof HTMLElement) || !content?.contains(field)) return;
    if (!field.matches('input, textarea, [contenteditable="true"]')) return;
    const container = content.getBoundingClientRect();
    const control = field.getBoundingClientRect();
    if (control.bottom > container.bottom || control.top < container.top) {
      field.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, [fittedViewport]);

  const dialog = (
    <Dialog
      open={isOpen}
      onClose={handleClose}
      container={inline ? () => inlineContainerRef.current : undefined}
      disablePortal={inline}
      hideBackdrop={inline}
      disableScrollLock={inline}
      disableEnforceFocus={inline}
      aria-modal={inline ? false : undefined}
      fullWidth
      fullScreen={fullScreen}
      maxWidth={maxWidth}
      slotProps={{
        paper: {
          ref: paperRef,
          ...(fittedViewport
            ? { style: { height: '100%', maxHeight: '100%' } }
            : fullScreen && contentLayout === 'sections' ? { style: { maxHeight: '100dvh' } } : {}),
        },
        ...(fittedViewport
          ? { container: { style: { position: 'absolute', top: fittedViewport.top, left: 0, right: 0, height: fittedViewport.height, padding: 0 } } }
          : fullScreen && contentLayout === 'sections' ? { container: { style: { padding: 0 } } } : {}),
      }}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      sx={{
        ...(inline ? {
          position: 'static',
          inset: 'auto',
          width: '100%',
          overflow: 'visible',
          '& .MuiDialog-container': { height: 'auto', minHeight: 0, width: '100%', padding: 0, display: 'block' },
          '& .MuiDialogContent-root': { maxHeight: 'none', height: 'auto', minHeight: 0, overflow: 'visible', flex: 'none' },
        } : {}),
        '& .MuiDialog-paper': {
          overflow: inline ? 'visible' : 'hidden',
          border: inline || fullScreen ? 0 : { xs: 0, sm: '1px solid' },
          borderColor: 'divider',
          borderRadius: fullScreen ? 0 : 'var(--radius-card)',
          // La sombra la pone el tema (MuiDialog): aqui vivia otra tinta verdosa
          // distinta de la escala, y eran dos verdades para la misma superficie.
          maxHeight: fullScreen ? '100dvh' : { xs: '100dvh', sm: 'calc(100dvh - 32px)' },
          width: fullScreen ? '100%' : { xs: '100%', sm: 'calc(100% - 24px)' },
          boxShadow: inline ? 'none' : 'var(--shadow-e5)',
          bgcolor: inline ? 'transparent' : 'background.paper',
          ...(inline ? { position: 'static', display: 'block', width: '100%', maxWidth: 'none', maxHeight: 'none', margin: 0 } : {}),
        },
        '& .app-modal-body, & .app-modal-body > *': {
          minWidth: 0,
          maxWidth: '100%',
        },
        '& .MuiBackdrop-root': {
          backgroundColor: compact ? 'rgba(15, 23, 42, .48)' : 'rgba(28, 10, 28, .62)',
          backdropFilter: compact ? 'blur(2px)' : 'blur(5px)',
        },
        ...(mobileSurface && compactScreen ? {
          '& .MuiDialog-container': {
            padding: '0 !important',
            alignItems: 'flex-end',
          },
          '& .MuiDialog-paper': {
            width: '100% !important',
            maxWidth: '100% !important',
            height: 'auto',
            maxHeight: 'calc(100dvh - 8px)',
            margin: '0 !important',
            border: 0,
            borderRadius: '20px 20px 0 0',
            overflow: 'hidden',
          },
          '& .MuiDialogContent-root': {
            flex: '0 1 auto',
            minHeight: 0,
            maxHeight: 'calc(100dvh - 92px)',
            overflowY: 'auto',
            px: 0,
            pt: 0,
            pb: actions ? 1.5 : SAFE_BOTTOM_PLUS,
            backgroundColor: 'background.paper',
            backgroundImage: 'none',
          },
          '& .app-modal-body': {
            border: 0,
            borderRadius: 0,
            boxShadow: 'none',
            bgcolor: 'transparent',
            p: 0,
          },
          '& .app-modal-header-icon': {
            width: 38,
            height: 38,
            borderRadius: '10px',
            boxShadow: 'none',
          },
          '& .app-modal-description': {
            display: '-webkit-box',
            overflow: 'hidden',
            WebkitBoxOrient: 'vertical',
            WebkitLineClamp: 2,
            fontSize: '.8rem',
            lineHeight: 1.4,
          },
          '& .MuiBackdrop-root': {
            backgroundColor: 'rgba(15, 23, 42, .44)',
            backdropFilter: 'blur(1px)',
          },
        } : {}),
      }}
    >
      <DialogTitle
        id={`${titleId}-header`}
        sx={{
          position: 'relative',
          overflow: 'hidden',
          borderBottom: '1px solid',
          borderColor: 'divider',
          background: toneStyles.background,
          px: { xs: 2.25, sm: 3.25 },
          py: compact ? { xs: 1.25, sm: 1.5 } : { xs: 2, sm: 2.5 },
          ...(compact && fullScreen && !inline && !mobileSurface
            ? { pt: 'calc(10px + env(safe-area-inset-top, 0px))' }
            : {}),
          pr: { xs: 7, sm: 8 },
          '&::before': {
            content: '""',
            position: 'absolute',
            inset: '0 0 auto 0',
            height: 4,
            background: toneStyles.accent,
          },
          '&::after': {
            content: '""',
            position: 'absolute',
            width: 150,
            height: 150,
            right: -52,
            top: -78,
            borderRadius: '50%',
            border: '24px solid rgba(255,255,255,.42)',
            pointerEvents: 'none',
          },
          ...(inline ? {
            background: 'transparent',
            position: 'relative',
            top: 'auto',
            zIndex: 'auto',
            backgroundColor: 'transparent',
            borderBottom: 0,
            boxShadow: 'none',
            px: 0,
            py: { xs: 1.5, sm: 2 },
            pr: { xs: 5, sm: 6 },
              '&::before, &::after': { display: 'none' },
          } : {}),
            ...(mobileSurface && compactScreen ? {
              background: 'background.paper',
              px: 2,
              py: 1.25,
              pr: 6,
              '&::before': { height: 3 },
              '&::after': { display: 'none' },
            } : {}),
        }}
        onTouchStart={(event: TouchEvent<HTMLDivElement>) => {
          if (!mobileSurface || !compactScreen) return;
          const touch = event.touches[0];
          touchStart.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
        }}
        onTouchEnd={(event: TouchEvent<HTMLDivElement>) => {
          if (!mobileSurface || !compactScreen || !touchStart.current) return;
          const touch = event.changedTouches[0];
          const start = touchStart.current;
          touchStart.current = null;
          if (!touch) return;
          const deltaY = touch.clientY - start.y;
          const deltaX = Math.abs(touch.clientX - start.x);
          if (deltaY > 72 && deltaY > deltaX * 1.25) onClose();
        }}
      >
        {mobileSurface && compactScreen && (
          <Box
            aria-hidden="true"
            sx={{
              position: 'absolute',
              top: 6,
              left: '50%',
              zIndex: 2,
              width: 34,
              height: 4,
              borderRadius: '999px',
              bgcolor: 'rgba(15,23,42,.18)',
              pointerEvents: 'none',
              transform: 'translateX(-50%)',
            }}
          />
        )}
        <Box sx={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, alignItems: { xs: 'stretch', sm: 'center' }, justifyContent: 'space-between', gap: 2 }}>
          <Box sx={{ display: 'flex', minWidth: 0, alignItems: 'flex-start', gap: 1.5 }}>
          <Box className="app-modal-header-icon" sx={{ mt: .15, display: 'grid', width: inline || compact ? 36 : 44, height: inline || compact ? 36 : 44, flexShrink: 0, placeItems: 'center', borderRadius: 'var(--radius-card)', bgcolor: toneStyles.iconBg, color: toneStyles.iconColor, boxShadow: inline ? 'none' : 'var(--shadow-e2)', border: inline ? 0 : '1px solid rgba(255,255,255,.5)' }}>
            <Icon size={inline || compact ? 17 : 19} />
          </Box>
          <Box sx={{ minWidth: 0 }}>
            {eyebrow && <Typography component="p" variant="overline" color="primary.main" sx={{ lineHeight: 1.25, fontWeight: 800, letterSpacing: '.11em' }}>{eyebrow}</Typography>}
            <Typography id={titleId} component="span" variant={compact ? 'inherit' : 'h6'} sx={{ display: 'block', fontWeight: 850, lineHeight: 1.3, fontSize: inline || compact ? '1.15rem' : undefined }}>
              {title}
            </Typography>
            {description && (
              <Typography id={descriptionId} className="app-modal-description" component="p" variant="body2" color="text.secondary" sx={{ mt: .5, maxWidth: 720, lineHeight: 1.55 }}>
                {description}
              </Typography>
            )}
          </Box>
          </Box>
          {headerAside && (
            <Box sx={{ minWidth: 0, flexShrink: 0, pr: { sm: 1 } }}>
              {headerAside}
            </Box>
          )}
        </Box>
        <IconButton aria-label="Cerrar" onClick={onClose} sx={{
          position: 'absolute',
          right: compact ? 8 : 14,
          top: compact ? fullScreen && !inline && !mobileSurface ? 'calc(6px + env(safe-area-inset-top, 0px))' : 6 : 14,
          zIndex: 3,
          ...(compact ? { minWidth: 44, minHeight: 44 } : {}),
        }}>
          <X size={19} />
        </IconButton>
      </DialogTitle>
      <DialogContent
        ref={contentRef}
        sx={{
          maxHeight: inline || workspace || compact ? 'none' : { xs: 'none', sm: '78vh' },
          overflowY: inline ? 'visible' : 'auto',
          height: inline ? 'auto' : undefined,
          // El gris de fondo es el del token, no un cuarto verdoso casi igual.
          backgroundColor: inline ? 'transparent' : 'background.default',
          backgroundImage: inline || compact ? 'none' : 'radial-gradient(circle at 100% 0%, rgba(139,61,89,.035), transparent 30%), radial-gradient(circle at 0% 100%, rgba(245,158,11,.035), transparent 28%)',
          px: inline ? 0 : contentLayout === 'sections' ? { xs: 1.5, sm: 2.5 } : { xs: 2, sm: 3.5 },
          pt: inline ? 0 : contentLayout === 'sections' ? 2.5 : { xs: 2.5, sm: 3.5 },
          // Con pie de acciones el safe-area lo pone el pie; sin él, el último
          // control del formulario es lo que queda bajo el indicador de inicio.
          pb: inline ? { xs: 3, sm: 5 } : { xs: actions ? 2.5 : SAFE_BOTTOM_PLUS, sm: contentLayout === 'sections' ? 2.5 : 3.5 },
          ...(compact && !inline ? {
            minHeight: 0,
            '&.MuiDialogContent-root': { pt: 1.75, ...(actions ? { pb: 1.75 } : {}) },
          } : {}),
        }}
      >
        <Box
          className={contentLayout === 'panel' ? 'app-modal-body shadow-e2' : 'app-modal-body'}
          sx={{
            border: inline || contentLayout !== 'panel' ? 0 : '1px solid',
            borderColor: 'divider',
            borderRadius: inline ? 0 : 'var(--radius-card)',
            bgcolor: inline || contentLayout !== 'panel' ? 'transparent' : 'background.paper',
            p: inline || contentLayout !== 'panel' ? 0 : { xs: 1.5, sm: 3 },
          ...(workspace ? { width: '100%', maxWidth: '1560px !important', mx: 'auto' } : {}),
          }}
        >
          {children}
        </Box>
      </DialogContent>
      {/* El pie no scrollea con el contenido: en pantalla completa el CTA tiene que
          seguir alcanzable con el pulgar sin recorrer un formulario largo. */}
      {actions && (
        <DialogActions
          sx={{
            position: inline ? 'static' : 'sticky',
            bottom: 0,
            zIndex: 1,
            flexShrink: 0,
            bgcolor: inline ? 'transparent' : 'background.paper',
            borderTop: inline ? 0 : '1px solid',
            borderColor: 'divider',
            px: inline ? 0 : compact ? { xs: 1.5, sm: 2.5 } : { xs: 2, sm: 3.5 },
            pt: compact ? 1.25 : { xs: 1.5, sm: 2 },
            pb: compact
              ? fullScreen ? 'max(10px, env(safe-area-inset-bottom, 0px))' : 1.25
              : { xs: SAFE_BOTTOM, sm: '22px' },
            gap: 1.25,
            '& > :not(style)': { m: 0 },
            flexDirection: { xs: 'column-reverse', sm: 'row' },
            '& .MuiButton-root': { width: { xs: '100%', sm: 'auto' }, minHeight: 44 },
            ...(compact ? {
              '&&': {
                minHeight: 0,
                flexDirection: 'row',
                flexWrap: 'wrap',
                '& > :not(style)': { width: 'auto' },
              },
            } : {}),
          }}
        >
          {actions}
        </DialogActions>
      )}
    </Dialog>
  );

  // MUI aislaría los hijos del body si la ficha en línea no tuviera un contenedor propio.
  return inline ? <div ref={inlineContainerRef} className="min-w-0">{dialog}</div> : dialog;
};
