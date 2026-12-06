import { ListToolbar, ListToolbarCheckbox, ListToolbarFilterGroup } from '@components/ui/ListToolbar';
import { Table, Tbody, Td, Th, Thead, Tr } from '@components/ui/Table';
import { useCallback, useEffect, useState } from 'react';
import Tooltip from '@mui/material/Tooltip';
import { BarChart3, CheckCircle2, ChevronDown, Clipboard, Crown, KeyRound, LogIn, MoreHorizontal, Plus, SlidersHorizontal, Users } from 'lucide-react';
import toast from '@components/mui/MuiToast';
import { Card } from '@components/ui/Card';
import { Badge } from '@components/ui/Badge';
import { Button } from '@components/ui/Button';
import { Dropdown, type DropdownItem } from '@components/ui/Dropdown';
import { Input } from '@components/ui/Input';
import { Modal } from '@components/ui/Modal';
import { useConfirm } from '@components/ui/ConfirmDialog';
import { ModuleLoader } from '@components/common/PageLoader';
import { EmptyState } from '@components/common/EmptyState';
import { AdminPageHeader } from '@features/admin/components/AdminPageHeader';
import { LoadError } from '@components/common/LoadError';
import { getApiErrorMessage } from '@services/api/client';
import { usePermissions } from '@hooks/usePermissions';
import { PERM } from '@constants/permissions';
import { ADMIN_LANDING_ORDER } from '@constants/adminNav';
import { formatDate } from '@lib/format';
import { cn } from '@lib/cn';
import { StatusBadge } from '@components/ui/StatusBadge';
import { geoApi } from '@features/geo/services/geo.service';
import type { Branch } from '@features/geo/types';
import { accessApi, type RoleRow, type StaffRow } from '../services/access.service';

const EMPTY_FORM = { email: '', password: '', firstName: '', lastName: '' };

const BRANCH_SCOPED_ROLE_CODES = new Set(['kitchen', 'purchasing', 'cashier', 'waiter', 'dispatcher', 'driver', 'branch_admin']);
const STAFF_STATUS = {
  ACTIVE: { label: 'Activo', variant: 'brand' },
  BLOCKED: { label: 'Bloqueado', variant: 'danger' },
  ARCHIVED: { label: 'Archivado', variant: 'neutral' },
} as const;

const isActiveStaff = (user: StaffRow) => user.status === 'ACTIVE' && !user.archivedAt;
const mobilePriority = (user: StaffRow) => user.archivedAt ? 2 : isActiveStaff(user) ? 0 : 1;

interface CreatedAccess {
  email: string;
  password: string;
  roleNames: string;
  scope: string;
  landing: string;
  loginUrl: string;
}

/** Usuarios internos: quien entra al panel y con que llaves. */
const UsersPage = () => {
  const { can, isSuperAdmin } = usePermissions();
  const canManage = can(PERM.USER_MANAGE);
  const confirm = useConfirm();

  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [isCreating, setIsCreating] = useState(false);
  const [editing, setEditing] = useState<StaffRow | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [roleIds, setRoleIds] = useState<number[]>([]);
  const [branchIds, setBranchIds] = useState<number[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  // Id de la fila cuya accion esta en vuelo: sin esto, ni el boton avisa de que se
  // pulso ni impide el segundo toque, que llega a un estado ya cambiado.
  const [busyId, setBusyId] = useState<number | null>(null);
  const [createdAccess, setCreatedAccess] = useState<CreatedAccess | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'BLOCKED'>('ALL');
  const [showArchived, setShowArchived] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sessionsUser, setSessionsUser] = useState<StaffRow | null>(null);
  const [sessions, setSessions] = useState<Awaited<ReturnType<typeof accessApi.sessions>>>([]);
  const [mfaUser, setMfaUser] = useState<StaffRow | null>(null);
  const [mfaSetup, setMfaSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);

  const selectedRoles = roles.filter((role) => roleIds.includes(role.id));
  const selectedPermissions = new Set(selectedRoles.flatMap((role) => role.permissions));
  /*
   * El aterrizaje sale de la MISMA tabla que el menu lateral y el recibidor
   * (`constants/adminNav.ts`). Aqui habia una tercera lista escrita a mano a la
   * que le faltaban Reclamaciones, Medios y Bitacora: se prometia una pantalla
   * distinta de la que el usuario iba a ver al ingresar.
   */
  const landing = ADMIN_LANDING_ORDER.find((entry) =>
    entry.anyOf.some((permission) => selectedPermissions.has(permission)),
  );
  const requiresBranch = selectedRoles.some((role) => BRANCH_SCOPED_ROLE_CODES.has(role.code));

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const [staffRows, roleRows, branchRows] = await Promise.all([
        accessApi.staff({ includeArchived: true }),
        accessApi.roles(),
        geoApi.getBranches(),
      ]);
      setStaff(staffRows);
      setRoles(roleRows.filter((role) => role.permissions.length > 0)); // roles internos
      setBranches(branchRows);
      setLoadError(null);
    } catch (error) {
      setLoadError(getApiErrorMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, []);

  const query = search.trim().toLocaleLowerCase('es');
  const filterCount = Number(statusFilter !== 'ALL') + Number(showArchived);
  const filtersActive = Boolean(query || filterCount);
  const clearFilters = () => {
    setSearch('');
    setStatusFilter('ALL');
    setShowArchived(false);
  };
  const visibleStaff = staff.filter((user) => {
    const haystack = [user.email, user.firstName, user.lastName, ...user.roles.map((role) => role.name)].filter(Boolean).join(' ').toLocaleLowerCase('es');
    return (!query || haystack.includes(query))
      && (statusFilter === 'ALL' || (statusFilter === 'ACTIVE' ? isActiveStaff(user) : user.status === 'BLOCKED'))
      && (showArchived || !user.archivedAt);
  });
  const mobileStaff = [...visibleStaff].sort((first, second) => mobilePriority(first) - mobilePriority(second));
  const activeCount = staff.filter(isActiveStaff).length;
  const branchNames = new Map(branches.map(({ id, name }) => [id, name]));
  const reviewAlerts = staff.filter((user) => {
    const dormant = user.lastLoginAt ? Date.now() - new Date(user.lastLoginAt).getTime() > 90 * 24 * 60 * 60 * 1000 : false;
    return !user.archivedAt && (user.mustChangePassword || !user.lastLoginAt || dormant || user.status === 'BLOCKED' || (user.isSuperAdmin && !user.mfaEnabled));
  }).length;

  useEffect(() => {
    void load();
  }, [load]);

  const openCreate = () => {
    setIsCreating(true);
    setEditing(null);
    setForm(EMPTY_FORM);
    setRoleIds([]);
    setBranchIds([]);
  };

  const openEdit = (user: StaffRow) => {
    setEditing(user);
    setIsCreating(false);
    setRoleIds(user.roles.map((role) => role.id));
    setBranchIds(user.branchIds);
  };

  const closeModal = () => {
    setIsCreating(false);
    setEditing(null);
  };

  const toggleRole = (id: number) => {
    setRoleIds((current) =>
      current.includes(id) ? current.filter((roleId) => roleId !== id) : [...current, id],
    );
  };

  const toggleBranch = (id: number) => {
    setBranchIds((current) => current.includes(id) ? current.filter((branchId) => branchId !== id) : [...current, id]);
  };

  const handleSave = async () => {
    if (roleIds.length === 0) {
      toast.error('Asigna al menos un rol');
      return;
    }
    if (requiresBranch && branchIds.length === 0) {
      toast.error('Este rol operativo necesita una cocina asignada');
      return;
    }

    setIsSaving(true);
    try {
      if (isCreating) {
        await accessApi.createStaff({
          ...form,
          roleIds,
          branchIds,
        });
        const selectedBranches = branches.filter((branch) => branchIds.includes(branch.id));
        setCreatedAccess({
          email: form.email,
          password: form.password,
          roleNames: selectedRoles.map((role) => role.name).join(', '),
          scope: selectedBranches.length ? selectedBranches.map((branch) => branch.name).join(', ') : 'Todas las sucursales (global)',
          landing: landing?.label ?? 'Sin pantalla asignada',
          loginUrl: `${window.location.origin}/ingresar`,
        });
        toast.success('Usuario creado e invitacion generada');
      } else if (editing) {
        await accessApi.updateStaffRoles(editing.id, {
          roleIds,
          branchIds,
          expectedVersion: editing.version,
        });
        toast.success('Roles actualizados. Deberá volver a ingresar para que apliquen.');
      }

      closeModal();
      await load();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  const copyCreatedAccess = async () => {
    if (!createdAccess) return;
    const text = [
      'Acceso al panel de Misky Challay',
      `Ingresar: ${createdAccess.loginUrl}`,
      `Usuario: ${createdAccess.email}`,
      `Contraseña temporal: ${createdAccess.password}`,
      `Rol: ${createdAccess.roleNames}`,
      `Alcance: ${createdAccess.scope}`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(text);
      toast.success('Acceso copiado');
    } catch {
      toast.error('No se pudo copiar; selecciona los datos manualmente');
    }
  };

  const fullNameOf = (user: StaffRow): string =>
    [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email || `Usuario #${user.id}`;

  const handleToggleStatus = async (user: StaffRow) => {
    const blocking = user.status === 'ACTIVE';

    if (blocking) {
      // Bloquear corta la sesion EN CURSO: el servidor sube la version del token.
      // Por eso se confirma, y por eso el aviso dice lo que va a pasar de verdad.
      const { confirmed } = await confirm({
        title: `¿Bloquear a ${fullNameOf(user)}?`,
        message:
          'Se cerrará su sesión de inmediato y no podrá volver a ingresar al panel hasta que lo actives otra vez. Su historial y sus acciones se conservan.',
        confirmLabel: 'Bloquear',
        tone: 'danger',
      });
      if (!confirmed) return;
    }

    setBusyId(user.id);
    try {
      await accessApi.setStatus(user.id, blocking ? 'BLOCKED' : 'ACTIVE', user.version, blocking ? 'Bloqueo solicitado desde el panel' : 'Reactivación solicitada desde el panel');
      toast.success(blocking ? 'Usuario bloqueado' : 'Usuario activado');
      await load();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleSuperAdmin = async (user: StaffRow) => {
    const granting = !user.isSuperAdmin;

    /*
     * Superadmin no es un rol: es saltarse la verificacion de permisos entera, en
     * los dos lados. Se pide teclear el email para que no se conceda desde un
     * boton llamado "Hacer SA" en una fila que se parece a las demas.
     */
    const { confirmed } = await confirm({
      title: granting ? '¿Conceder superadmin?' : '¿Retirar el superadmin?',
      message: granting
        ? `${fullNameOf(user)} podrá hacer TODO en el sistema sin ninguna verificación de permisos: mover dinero, cambiar precios, editar roles y crear usuarios. No hay forma de limitarlo después salvo retirándoselo.`
        : `${fullNameOf(user)} pasará a depender solo de los permisos de sus roles, y su sesión actual se cerrará. Si es la última persona con superadmin, el sistema lo impedirá.`,
      confirmLabel: granting ? 'Conceder superadmin' : 'Retirar superadmin',
      tone: 'danger',
      requireTypedText: user.email ?? undefined,
    });
    if (!confirmed) return;

    setBusyId(user.id);
    try {
      await accessApi.setSuperAdmin(user.id, granting, user.version, granting ? 'Concesión aprobada por superadmin' : 'Retiro aprobado por superadmin');
      toast.success(granting ? 'Superadmin concedido' : 'Superadmin retirado');
      await load();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setBusyId(null);
    }
  };

  const openSessions = async (user: StaffRow) => {
    try {
      setSessions(await accessApi.sessions(user.id));
      setSessionsUser(user);
    } catch (error) { toast.error(getApiErrorMessage(error)); }
  };

  const revokeUserSessions = async (sessionId?: number) => {
    if (!sessionsUser) return;
    await accessApi.revokeSessions(sessionsUser.id, sessionId);
    setSessions(await accessApi.sessions(sessionsUser.id));
    toast.success('Sesiones revocadas');
  };

  const openMfa = async (user: StaffRow) => {
    try {
      const setup = await accessApi.prepareMfa(user.id);
      setMfaUser(user); setMfaSetup(setup); setMfaCode(''); setRecoveryCodes([]);
    } catch (error) { toast.error(getApiErrorMessage(error)); }
  };

  const confirmMfa = async () => {
    if (!mfaUser || !mfaCode) return;
    try {
      const result = await accessApi.confirmMfa(mfaUser.id, mfaCode);
      setRecoveryCodes(result.recoveryCodes); toast.success('MFA activado'); await load();
    } catch (error) { toast.error(getApiErrorMessage(error)); }
  };

  const disableMfa = async (user: StaffRow) => {
    const { confirmed } = await confirm({ title: '¿Desactivar MFA?', message: `Se quitará la segunda verificación de ${fullNameOf(user)}.`, confirmLabel: 'Desactivar', tone: 'danger' });
    if (!confirmed) return;
    try { await accessApi.disableMfa(user.id, user.version, 'Desactivación solicitada por superadmin'); toast.success('MFA desactivado'); await load(); } catch (error) { toast.error(getApiErrorMessage(error)); }
  };

  const archiveUser = async (user: StaffRow) => {
    const { confirmed } = await confirm({ title: `¿Archivar a ${fullNameOf(user)}?`, message: 'Se bloqueará la cuenta, se revocarán sus sesiones y se conservará el historial.', confirmLabel: 'Archivar usuario', tone: 'danger' });
    if (!confirmed) return;
    try { await accessApi.archiveStaff(user.id, user.version, 'Baja de acceso interno'); toast.success('Usuario archivado'); await load(); } catch (error) { toast.error(getApiErrorMessage(error)); }
  };

  const scopeOf = (user: StaffRow) => user.branchIds.map((id) => branchNames.get(id) ?? `#${id}`).join(', ');

  const staffActions = (user: StaffRow) => {
    if (!canManage) return null;

    const actions: DropdownItem[] = [{ label: 'Sesiones', onClick: () => void openSessions(user) }];
    if (user.isSuperAdmin) {
      actions.push({
        label: user.mfaEnabled ? 'Desactivar MFA' : 'Configurar MFA',
        onClick: () => user.mfaEnabled ? void disableMfa(user) : void openMfa(user),
        danger: user.mfaEnabled,
      });
    }
    if (isSuperAdmin) {
      actions.push({
        label: user.isSuperAdmin ? 'Quitar superadmin' : 'Conceder superadmin',
        onClick: () => void handleToggleSuperAdmin(user),
      });
    }
    actions.push({
      label: user.status === 'ACTIVE' ? 'Bloquear' : 'Activar',
      onClick: () => void handleToggleStatus(user),
      danger: user.status === 'ACTIVE',
    }, user.archivedAt ? {
      label: 'Restaurar usuario',
      onClick: () => void accessApi.restoreStaff(user.id, user.version).then(load).catch((error) => toast.error(getApiErrorMessage(error))),
    } : {
      label: 'Archivar usuario',
      onClick: () => void archiveUser(user),
      danger: true,
    });

    return (
      <div className="flex min-w-0 flex-wrap items-center gap-2 @min-[760px]:justify-end">
        <Button size="sm" variant="outline" onClick={() => openEdit(user)} disabled={busyId !== null} sx={{ minHeight: 44 }}>
          Roles y alcance
        </Button>
        <Dropdown
          align="right"
          disabled={busyId !== null}
          className="[&>button]:min-h-[44px] [&>button]:gap-1.5 [&>button]:px-2.5"
          trigger={(
            <>
              <MoreHorizontal aria-hidden="true" className="size-4" />
              Acciones<span className="sr-only"> de {fullNameOf(user)}</span>
            </>
          )}
          items={actions}
        />
      </div>
    );
  };

  if (isLoading) return <ModuleLoader />;

  return (
    <div className="@container grid min-w-0 gap-3 sm:gap-4">
      <AdminPageHeader className="mb-0" eyebrow="Acceso interno" title="Personal interno" icon={Users} />

      {loadError ? (
        <LoadError message={loadError} onRetry={() => void load()} />
      ) : (
        <>
          <div className={cn('grid min-w-0 items-start gap-2', canManage && 'grid-cols-[minmax(0,1fr)_auto]')}>
            <details className="group min-w-0 rounded-card border border-line bg-surface">
              <summary className="flex box-border min-h-[44px] cursor-pointer list-none flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-card px-2.5 py-2 focus-visible:outline-2 focus-visible:outline-brand-600 [&::-webkit-details-marker]:hidden">
                <span className="flex min-w-0 items-center gap-1.5 text-sm font-bold text-ink">
                  <BarChart3 aria-hidden="true" className="size-4 shrink-0 text-brand-700" />
                  Resumen de accesos
                </span>
                <span className="flex flex-wrap items-center gap-1.5">
                  <Badge variant={activeCount > 0 ? 'brand' : 'neutral'}>{activeCount} {activeCount === 1 ? 'activo' : 'activos'}</Badge>
                  <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-ink-muted group-open:rotate-180" />
                </span>
              </summary>
              <div className="grid min-w-0 gap-3 border-t border-line p-3">
                <dl className="grid grid-cols-2 gap-2 @min-[560px]:grid-cols-3" aria-label="Indicadores de acceso interno">
                  <div className="rounded-field bg-surface-muted p-2.5">
                    <dt className="text-xs font-semibold text-ink-muted">Personal sin archivar</dt>
                    <dd className="mt-1 text-lg font-extrabold tabular-nums text-ink">{staff.filter((user) => !user.archivedAt).length}</dd>
                  </div>
                  <div className="rounded-field bg-brand-50 p-2.5">
                    <dt className="text-xs font-semibold text-brand-800">Superadmins con MFA</dt>
                    <dd className="mt-1 text-lg font-extrabold tabular-nums text-brand-800">{staff.filter((user) => user.isSuperAdmin && user.mfaEnabled).length}</dd>
                  </div>
                  <div className={cn('col-span-2 rounded-field p-2.5 @min-[560px]:col-span-1', reviewAlerts ? 'bg-amber-50 text-amber-900' : 'bg-surface-muted text-ink')}>
                    <dt className="text-xs font-semibold">Revisiones pendientes</dt>
                    <dd className="mt-1 text-lg font-extrabold tabular-nums">{reviewAlerts}</dd>
                  </div>
                </dl>
                {canManage && (
                  <p className="rounded-field bg-surface-muted p-2.5 text-xs leading-relaxed text-ink-muted">
                    Después de crear un usuario y asignarle un rol y el alcance, puedes compartir sus datos de acceso. El personal ingresa en <strong className="text-ink">/ingresar</strong> y ve los módulos de su rol.
                  </p>
                )}
              </div>
            </details>
            {canManage && (
              <Tooltip title="Nuevo usuario" disableInteractive>
                <Button aria-label="Nuevo usuario" size="sm" onClick={openCreate} sx={{ minWidth: 44, minHeight: 44, gap: 1 }}>
                  <Plus aria-hidden="true" className="size-4" />
                  <span className="hidden min-[480px]:inline">Nuevo usuario</span>
                </Button>
              </Tooltip>
            )}
          </div>

          <ListToolbar
            compact
            ariaLabel="Buscar y filtrar personal interno"
            search={{ label: 'Buscar usuario o rol', placeholder: 'Buscar personal', value: search, onChange: setSearch }}
            hint={filtersOpen ? 'Busca por nombre, correo o rol.' : undefined}
            results={filtersOpen ? `${visibleStaff.length} ${visibleStaff.length === 1 ? 'persona' : 'personas'} con estos filtros` : undefined}
            onReset={filtersOpen && filtersActive ? clearFilters : undefined}
            filters={filtersOpen ? (
              <div id="staff-filters" className="flex min-w-0 flex-wrap items-end gap-3">
                <ListToolbarFilterGroup<typeof statusFilter>
                  label="Estado"
                  ariaLabel="Filtrar personal por estado"
                  value={statusFilter}
                  onChange={setStatusFilter}
                  options={[{ value: 'ALL', label: 'Todos' }, { value: 'ACTIVE', label: 'Activos' }, { value: 'BLOCKED', label: 'Bloqueados' }]}
                />
                <ListToolbarCheckbox label="Mostrar archivados" checked={showArchived} onChange={setShowArchived} />
              </div>
            ) : undefined}
          >
            <Button size="sm" variant="outline" leftIcon={<SlidersHorizontal aria-hidden="true" className="size-4" />}
              aria-expanded={filtersOpen}
              aria-controls={filtersOpen ? 'staff-filters' : undefined}
              onClick={() => setFiltersOpen((current) => !current)}
              sx={{ minHeight: 44 }}
            >
              Filtros{filterCount > 0 && <Badge variant="brand" className="ml-1" aria-label={filterCount === 1 ? '1 filtro activo' : `${filterCount} filtros activos`}>{filterCount}</Badge>}
            </Button>
          </ListToolbar>

          {visibleStaff.length === 0 ? (
            <EmptyState
              variant="inset"
              icon={Users}
              title={filtersActive ? 'Ningún usuario coincide' : 'Todavía no hay personal interno'}
              action={filtersActive ? <Button size="sm" variant="outline" onClick={clearFilters}>Quitar filtros</Button> : undefined}
            />
          ) : (
            <>
              <div className="hidden overflow-x-auto rounded-card border border-line bg-surface shadow-e1 @min-[760px]:block">
                <Table framed={false} className="w-full min-w-[720px] text-sm">
                  <caption className="sr-only">Personal interno con sus roles, su sucursal y el estado de su cuenta</caption>
                  <Thead className="border-b border-line bg-surface-muted text-left text-xs uppercase tracking-wide text-ink-muted">
                    <Tr>
                      <Th scope="col" className="p-3">Usuario</Th>
                      <Th scope="col" className="p-3">Roles</Th>
                      <Th scope="col" className="p-3">Sucursal</Th>
                      <Th scope="col" className="p-3">Estado</Th>
                      <Th scope="col" className="p-3">Último acceso</Th>
                      {canManage && <Th scope="col" className="p-3 text-right">Acciones</Th>}
                    </Tr>
                  </Thead>
                  <Tbody>
                    {visibleStaff.map((user) => (
                      <Tr key={user.id} className="border-b border-line last:border-0">
                        <Td className="p-3">
                          <p className="flex min-w-0 flex-wrap items-center gap-1.5 font-semibold wrap-anywhere text-ink">
                            {fullNameOf(user)}
                            {user.isSuperAdmin && <Badge variant="accent"><Crown aria-hidden="true" className="size-3" /> Superadmin</Badge>}
                          </p>
                          <p className="text-xs wrap-anywhere text-ink-muted">{user.email}</p>
                        </Td>
                        <Td className="p-3 text-xs wrap-anywhere text-ink-muted">{user.roles.map((role) => role.name).join(', ') || 'Sin rol asignado'}</Td>
                        <Td className="p-3 text-xs wrap-anywhere text-ink-muted">{scopeOf(user) || <span className="text-brand-700">Todas (global)</span>}</Td>
                        <Td className="p-3">
                          <StatusBadge status={user.archivedAt ? 'ARCHIVED' : user.status} map={STAFF_STATUS} fallback={STAFF_STATUS.BLOCKED} />
                        </Td>
                        <Td className="p-3 text-xs text-ink-muted">{user.lastLoginAt ? formatDate(user.lastLoginAt) : 'Nunca'}</Td>
                        {canManage && <Td className="p-3">{staffActions(user)}</Td>}
                      </Tr>
                    ))}
                  </Tbody>
                </Table>
              </div>

              <div role="list" aria-label="Listado de personal interno" className="grid min-w-0 gap-3 @min-[760px]:hidden">
                {mobileStaff.map((user) => (
                  <Card key={user.id} role="listitem" shadow="none" className={cn('min-w-0 p-3', isActiveStaff(user) && 'border-brand-200')}>
                    <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
                      <h2 className="min-w-0 text-sm font-extrabold wrap-anywhere text-ink">{fullNameOf(user)}</h2>
                      <StatusBadge status={user.archivedAt ? 'ARCHIVED' : user.status} map={STAFF_STATUS} fallback={STAFF_STATUS.BLOCKED} />
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                      <p className="min-w-0 text-xs wrap-anywhere text-ink-muted">{user.email}</p>
                      {user.isSuperAdmin && <Badge variant="accent"><Crown aria-hidden="true" className="size-3" /> Superadmin</Badge>}
                    </div>
                    <dl className="mt-2 grid min-w-0 grid-cols-2 gap-x-2 gap-y-1.5 rounded-field bg-brand-50/60 px-2.5 py-2 text-xs">
                      <div className="min-w-0">
                        <dt className="text-ink-muted">Roles</dt>
                        <dd className="font-semibold wrap-anywhere text-ink">{user.roles.map((role) => role.name).join(', ') || 'Sin rol asignado'}</dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-ink-muted">Alcance</dt>
                        <dd className="font-semibold wrap-anywhere text-ink">{scopeOf(user) || 'Todas las sucursales'}</dd>
                      </div>
                      <div className="col-span-2 flex min-w-0 flex-wrap gap-x-1.5 text-ink-muted">
                        <dt>Último acceso</dt>
                        <dd className="wrap-anywhere">{user.lastLoginAt ? formatDate(user.lastLoginAt) : 'Nunca'}</dd>
                      </div>
                    </dl>
                    {canManage && <div className="mt-2 border-t border-line pt-2">{staffActions(user)}</div>}
                  </Card>
                ))}
              </div>
            </>
          )}
        </>
      )}

      <Modal
        isOpen={isCreating || editing !== null}
        onClose={closeModal}
        title={isCreating ? 'Nuevo usuario interno' : `Roles de ${editing?.firstName ?? ''}`}
        description="Sin sucursal asignada, el usuario tiene alcance global."
        icon={isCreating ? Users : KeyRound}
        eyebrow={isCreating ? 'Alta de personal' : 'Accesos y alcance'}
        disableBackdropClose
        actions={<><Button variant="outline" disabled={isSaving} onClick={closeModal}>Cancelar</Button><Button isLoading={isSaving} onClick={() => void handleSave()}>{isCreating ? 'Crear usuario' : 'Guardar cambios'}</Button></>}
      >
        <div className="grid gap-4">
          {isCreating && (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  label="Nombre"
                  value={form.firstName}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, firstName: event.target.value }))
                  }
                />
                <Input
                  label="Apellido"
                  value={form.lastName}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, lastName: event.target.value }))
                  }
                />
              </div>

              <Input
                label="Email"
                type="email"
                value={form.email}
                onChange={(event) =>
                  setForm((current) => ({ ...current, email: event.target.value }))
                }
              />

              <Input
                label="Contrasena temporal"
                type="text"
                value={form.password}
                onChange={(event) =>
                  setForm((current) => ({ ...current, password: event.target.value }))
                }
                hint="Minimo 8 caracteres. El usuario deberia cambiarla luego."
              />
            </>
          )}

          <div>
            <p className="mb-1.5 text-sm font-medium text-ink">Roles</p>
            <div className="grid gap-1 rounded-card border border-line p-3">
              {roles.map((role) => (
                <label
                  key={role.id}
                  className="flex cursor-pointer items-start gap-2 rounded-field px-2 py-1.5 text-sm hover:bg-surface-muted"
                >
                  <input
                    type="checkbox"
                    checked={roleIds.includes(role.id)}
                    onChange={() => toggleRole(role.id)}
                    className="mt-0.5 size-4 accent-brand-600"
                  />
                  <span>
                    <span className="font-medium text-ink">{role.name}</span>
                    <span className="block text-xs text-ink-muted">{role.description}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-sm font-medium text-ink">Sucursales asignadas</p>
            <div className="grid gap-1 rounded-card border border-line p-3 sm:grid-cols-2">
              {branches.map((branch) => (
                <label key={branch.id} className="flex cursor-pointer items-center gap-2 rounded-field px-2 py-1.5 text-sm hover:bg-surface-muted">
                  <input type="checkbox" checked={branchIds.includes(branch.id)} onChange={() => toggleBranch(branch.id)} className="size-4 accent-brand-600" />
                  <span>{branch.name}</span>
                </label>
              ))}
            </div>
          </div>

          <div
            className={cn(
              'rounded-card border p-3 text-sm',
              landing && !(requiresBranch && branchIds.length === 0)
                ? 'border-brand-200 bg-brand-50 text-brand-800'
                : 'border-amber-200 bg-amber-50 text-amber-800',
            )}
          >
            {landing ? (
              <p className="flex items-center gap-2 font-medium">
                <LogIn className="size-4" /> Al ingresar abrirá: {landing.label}
              </p>
            ) : (
              <p className="font-medium">Los roles seleccionados todavía no permiten abrir una pantalla.</p>
            )}
            <p className="mt-1 text-xs opacity-80">
              {requiresBranch && branchIds.length === 0
                ? 'Selecciona una cocina: este es un rol operativo y no debe quedar con alcance global.'
                : branchIds.length === 0
                  ? 'Alcance global sobre todas las sucursales.'
                  : `Trabajará solamente en ${branches.filter((branch) => branchIds.includes(branch.id)).map((branch) => branch.name).join(', ')}.`}
            </p>
          </div>

          {editing && (
            <p className="text-xs text-ink-muted">
              Al guardar, {fullNameOf(editing)} tendrá que volver a ingresar: los permisos y la
              sucursal viajan dentro de su sesión.
            </p>
          )}

        </div>
      </Modal>

      <Modal
        isOpen={createdAccess !== null}
        onClose={() => setCreatedAccess(null)}
        title="Acceso del usuario creado"
        description="Comparte estos datos una sola vez. Si SMTP está configurado, el sistema también envía la invitación por correo."
        icon={CheckCircle2}
        eyebrow="Usuario creado correctamente"
        tone="neutral"
      >
        {createdAccess && (
          <div className="grid gap-4">
            <div className="flex items-start gap-3 rounded-card border border-brand-200 bg-brand-50 p-3 text-brand-800">
              <CheckCircle2 className="mt-0.5 size-5 shrink-0" />
              <div>
                <p className="font-semibold">Usuario listo para ingresar</p>
                <p className="mt-0.5 text-xs">Será dirigido a {createdAccess.landing} según sus permisos.</p>
              </div>
            </div>

            <dl className="divide-y divide-line overflow-hidden rounded-card border border-line text-sm">
              <div className="grid grid-cols-[110px_1fr] gap-3 p-3"><dt className="text-ink-muted">Ingreso</dt><dd className="break-all font-medium text-ink">{createdAccess.loginUrl}</dd></div>
              <div className="grid grid-cols-[110px_1fr] gap-3 p-3"><dt className="text-ink-muted">Usuario</dt><dd className="break-all font-medium text-ink">{createdAccess.email}</dd></div>
              <div className="grid grid-cols-[110px_1fr] gap-3 p-3"><dt className="text-ink-muted">Contraseña</dt><dd className="break-all font-mono font-semibold text-ink">{createdAccess.password}</dd></div>
              <div className="grid grid-cols-[110px_1fr] gap-3 p-3"><dt className="text-ink-muted">Rol</dt><dd className="text-ink">{createdAccess.roleNames}</dd></div>
              <div className="grid grid-cols-[110px_1fr] gap-3 p-3"><dt className="text-ink-muted">Alcance</dt><dd className="text-ink">{createdAccess.scope}</dd></div>
            </dl>

            <p className="text-xs text-ink-muted">El usuario debe cambiar la contraseña temporal desde Mi perfil después de ingresar.</p>
            <Button className="w-full" leftIcon={<Clipboard className="size-4" />} onClick={copyCreatedAccess}>
              Copiar datos de acceso
            </Button>
          </div>
        )}
      </Modal>

      <Modal isOpen={sessionsUser !== null} onClose={() => setSessionsUser(null)} title={`Sesiones de ${sessionsUser ? fullNameOf(sessionsUser) : ''}`} description="Revoca accesos perdidos o sesiones que ya no reconozcas." icon={KeyRound}>
        <div className="grid gap-3">
          {sessions.map((session) => (
            <div key={session.id} className="rounded-card border border-line p-3 text-sm">
              <div className="flex items-start justify-between gap-3"><div><p className="font-semibold text-ink">{session.deviceLabel || 'Dispositivo sin identificar'}</p><p className="text-xs text-ink-muted">Último acceso: {formatDate(session.lastSeenAt)} · IP {session.ip ?? '—'}</p></div><StatusBadge status={session.active ? 'ACTIVE' : 'REVOKED'} map={{ ACTIVE: { label: 'Activa', variant: 'success' }, REVOKED: { label: 'Revocada', variant: 'neutral' } }} /></div>
              {session.active && <Button className="mt-2" size="sm" variant="outline" onClick={() => void revokeUserSessions(session.id)}>Revocar esta sesión</Button>}
            </div>
          ))}
          {sessions.length === 0 && <p className="rounded-card border border-dashed border-line p-6 text-center text-sm text-ink-muted">No hay sesiones registradas.</p>}
          {sessions.some((session) => session.active) && <Button variant="ghost" className="text-red-700" onClick={() => void revokeUserSessions()}>Revocar todas</Button>}
        </div>
      </Modal>

      <Modal isOpen={mfaUser !== null} onClose={() => { setMfaUser(null); setMfaSetup(null); setRecoveryCodes([]); }} title="Configurar MFA" description="Escanea el código en tu aplicación autenticadora y confirma el código de seis dígitos." icon={KeyRound}>
        {mfaSetup && <div className="grid gap-4"><div className="rounded-card border border-line bg-surface-muted p-3 text-xs"><p className="font-bold text-ink">Secreto manual</p><code className="mt-1 block break-all text-ink-muted">{mfaSetup.secret}</code><p className="mt-2 text-ink-muted">URI: {mfaSetup.otpauthUrl}</p></div><Input label="Código MFA" inputMode="numeric" value={mfaCode} onChange={(event) => setMfaCode(event.target.value)} /><Button onClick={() => void confirmMfa()} disabled={mfaCode.length !== 6}>Confirmar MFA</Button>{recoveryCodes.length > 0 && <div className="rounded-card border border-amber-200 bg-amber-50 p-3 text-sm"><p className="font-bold text-amber-900">Códigos de recuperación</p><p className="mt-1 text-xs text-amber-800">Guárdalos ahora. Se muestran una sola vez.</p><code className="mt-2 block break-all text-amber-900">{recoveryCodes.join(' · ')}</code></div>}</div>}
      </Modal>
    </div>
  );
};
export default UsersPage;
