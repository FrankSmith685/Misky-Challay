import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, AlertOctagon, BarChart3, ChevronDown, Copy, Eye, KeyRound, Lock, MapPin, Plus, ShieldCheck, SlidersHorizontal, Trash2, Users } from 'lucide-react';
import toast from '@components/mui/MuiToast';
import { Badge } from '@components/ui/Badge';
import { Card, CardDescription } from '@components/ui/Card';
import { Button } from '@components/ui/Button';
import { FormGrid, FormSection } from '@components/ui/FormSection';
import { Input } from '@components/ui/Input';
import { ListToolbar, ListToolbarCheckbox } from '@components/ui/ListToolbar';
import { Modal } from '@components/ui/Modal';
import { useConfirm } from '@components/ui/ConfirmDialog';
import { ModuleLoader } from '@components/common/PageLoader';
import { AdminPageHeader } from '@features/admin/components/AdminPageHeader';
import { LoadError } from '@components/common/LoadError';
import { EmptyState } from '@components/common/EmptyState';
import { getApiErrorMessage } from '@services/api/client';
import { usePermissions } from '@hooks/usePermissions';
import { PERM } from '@constants/permissions';
import { cn } from '@lib/cn';
import { accessApi, type PermissionGroup, type RoleImpact, type RoleRow } from '../services/access.service';
import { OperationsMetricStrip } from '../components/OperationsMetricStrip';

const RISK_LABELS = { NONE: 'Sin permisos', NORMAL: 'Normal', HIGH: 'Alto', CRITICAL: 'Crítico' };
const RISK_TONES = { NONE: 'neutral', NORMAL: 'neutral', HIGH: 'warning', CRITICAL: 'danger' } as const;

/**
 * Roles y permisos.
 *
 * El ROL es un paquete de permisos con nombre. Aqui se arman esos paquetes sin
 * programar: un rol nuevo es una fila en la base de datos, no un despliegue.
 */
const RolesPage = () => {
  const { can, isSuperAdmin, permissions: ownPermissions } = usePermissions();
  const canManage = can(PERM.ROLE_MANAGE);
  const confirm = useConfirm();

  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [groups, setGroups] = useState<PermissionGroup[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [editing, setEditing] = useState<RoleRow | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [form, setForm] = useState({ code: '', name: '', description: '', reason: '' });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [isSaving, setIsSaving] = useState(false);
  // Id del rol que se esta borrando: sin esto el segundo clic llega a un rol que
  // ya no existe y el usuario recibe un 404 que no explica nada.
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [impact, setImpact] = useState<RoleImpact | null>(null);
  const [impactLoading, setImpactLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const loadId = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++loadId.current;
    setIsLoading(true);
    try {
      const [roleRows, permissionGroups] = await Promise.all([
        accessApi.roles(showArchived),
        accessApi.permissions(),
      ]);
      if (loadId.current !== requestId) return;
      setRoles(roleRows);
      setGroups(permissionGroups);
      setLoadError(null);
    } catch (error) {
      // Antes el fallo era un toast y una rejilla vacia: se leia como "no hay
      // ningun rol", que en esta pantalla es una afirmacion imposible.
      if (loadId.current === requestId) setLoadError(getApiErrorMessage(error));
    } finally {
      if (loadId.current === requestId) setIsLoading(false);
    }
  }, [showArchived]);

  useEffect(() => {
    void load();
  }, [load]);

  const openCreate = () => {
    setIsCreating(true);
    setEditing(null);
    setForm({ code: '', name: '', description: '', reason: '' });
    setSelected(new Set());
    setImpact(null);
  };

  const openEdit = (role: RoleRow) => {
    setEditing(role);
    setIsCreating(false);
    setForm({ code: role.code, name: role.name, description: role.description ?? '', reason: '' });
    setSelected(new Set(role.permissions));
    setImpact(null);
  };

  const editingId = editing?.id;
  useEffect(() => {
    if (editingId == null) return;
    let current = true;
    setImpactLoading(true);
    void accessApi.roleImpact(editingId)
      .then((result) => { if (current) setImpact(result); })
      .catch(() => { if (current) setImpact(null); })
      .finally(() => { if (current) setImpactLoading(false); });
    return () => { current = false; };
  }, [editingId]);

  const openClone = (role: RoleRow) => {
    setIsCreating(true);
    setEditing(null);
    setForm({ code: `${role.code}_copy`, name: `${role.name} (copia)`, description: role.description ?? '', reason: '' });
    setSelected(new Set(role.permissions));
    setImpact(null);
  };

  const closeModal = () => {
    setEditing(null);
    setIsCreating(false);
  };

  const toggle = (code: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  const handleSave = async () => {
    // Solo al CREAR se exige marcar algo: un rol nuevo sin permisos no sirve para
    // nada. Al editar, quedarse en cero es una decision legitima (deja al rol sin
    // acceso al panel) y exigir uno obligaba a otorgar algo para poder salir.
    if (isCreating && selected.size === 0) {
      toast.error('Marca al menos un permiso');
      return;
    }
    if (!form.reason.trim()) {
      toast.error('Indica el motivo del cambio de acceso');
      return;
    }

    if (editing && editing.userCount > 0) {
      const { confirmed } = await confirm({
        title: `¿Guardar los permisos de ${editing.name}?`,
        message: `El cambio se aplica ahora mismo a ${editing.userCount} usuario${editing.userCount === 1 ? '' : 's'} con este rol. Tendrán que volver a ingresar para que surta efecto.`,
        confirmLabel: 'Guardar permisos',
      });
      if (!confirmed) return;
    }

    setIsSaving(true);
    try {
      if (isCreating) {
        await accessApi.createRole({
          code: form.code.trim(),
          name: form.name.trim(),
          description: form.description.trim() || undefined,
          permissions: [...selected],
          reason: form.reason.trim(),
        });
        toast.success('Rol creado');
      } else if (editing) {
        await accessApi.updateRole(editing.id, {
          name: form.name.trim(),
          description: form.description.trim(),
          permissions: [...selected],
          reason: form.reason.trim(),
        });
        toast.success('Rol actualizado');
      }

      closeModal();
      await load();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (role: RoleRow) => {
    const { confirmed } = await confirm({
      title: `¿Archivar el rol ${role.name}?`,
      message:
        'El rol se archivará para conservar su historial. Solo se puede archivar si ya no lo tiene ningún usuario.',
      confirmLabel: 'Archivar rol',
      tone: 'danger',
    });
    if (!confirmed) return;
    const reason = window.prompt('Motivo para archivar este rol');
    if (!reason?.trim()) return;

    setDeletingId(role.id);
    try {
      await accessApi.deleteRole(role.id, reason.trim());
      toast.success('Rol archivado');
      await load();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setDeletingId(null);
    }
  };

  const handleRestore = async (role: RoleRow) => {
    const reason = window.prompt('Motivo para restaurar este rol');
    if (!reason?.trim()) return;
    try {
      await accessApi.restoreRole(role.id, reason.trim());
      toast.success('Rol restaurado');
      await load();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    }
  };

  const selectedMissingDependencies = [...selected].flatMap((code) => {
    const permission = groups.flatMap((group) => group.permissions).find((item) => item.code === code);
    return (permission?.dependencies ?? []).filter((dependency) => !selected.has(dependency));
  }).filter((code, index, all) => all.indexOf(code) === index);
  const selectedRisk = groups.flatMap((group) => group.permissions).filter((permission) => selected.has(permission.code));
  const selectedRiskLevel = selectedRisk.some((permission) => permission.risk === 'CRITICAL') ? 'CRITICAL' : selectedRisk.some((permission) => permission.risk === 'HIGH') ? 'HIGH' : selected.size ? 'NORMAL' : 'NONE';
  const selectedBranchScoped = selectedRisk.some((permission) => permission.scope === 'BRANCH');
  const selectedConflictReasons = [
    selected.has('payment.refund') && selected.has('payment.verify') ? 'Verifica pagos y aprueba reembolsos' : null,
    selected.has('user.manage') && selected.has('audit.read') ? 'Gestiona usuarios y consulta su propia auditoría' : null,
    selected.has('catalog.product.write') && selected.has('payment.verify') ? 'Combina catálogo y validación de pagos' : null,
    selected.has('procurement.manage') && selected.has('cake.finance.manage') ? 'Combina compras y finanzas' : null,
  ].filter((reason): reason is string => Boolean(reason));

  const query = search.trim().toLocaleLowerCase('es');
  const visibleRoles = roles
    .filter((role) => !query || [role.name, role.code].some((value) => value.toLocaleLowerCase('es').includes(query)))
    .sort((first, second) => Number(first.isArchived) - Number(second.isArchived));

  return (
    <div className="@container grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 sm:gap-4">
      <AdminPageHeader
        className="mb-0"
        eyebrow="Seguridad"
        title="Roles y permisos"
        icon={ShieldCheck}
      />

      <ListToolbar
        compact
        ariaLabel="Buscar y filtrar roles"
        search={{ label: 'Buscar roles', placeholder: 'Buscar', value: search, onChange: setSearch, className: 'basis-24 @min-[400px]:basis-36' }}
        hint={filtersOpen ? 'Busca por nombre o código.' : undefined}
        filters={filtersOpen ? (
          <div id="roles-filters" className="w-full min-w-0">
            <ListToolbarCheckbox label="Mostrar archivados" checked={showArchived} onChange={setShowArchived} />
          </div>
        ) : undefined}
      >
        <Button
          size="sm"
          variant={showArchived ? 'secondary' : 'outline'}
          aria-label="Filtros de roles"
          title="Filtros de roles"
          aria-expanded={filtersOpen}
          aria-controls={filtersOpen ? 'roles-filters' : undefined}
          onClick={() => setFiltersOpen((open) => !open)}
          sx={{ minHeight: 44, minWidth: 44 }}
        >
          <SlidersHorizontal aria-hidden="true" className="size-4" />
          <span className="ml-2 hidden @min-[400px]:inline">Filtros</span>
        </Button>
        {canManage && (
          <Button
            size="sm"
            leftIcon={<Plus aria-hidden="true" className="size-4" />}
            onClick={openCreate}
            disabled={isLoading || Boolean(loadError)}
            sx={{ minHeight: 44 }}
          >
            Crear rol
          </Button>
        )}
      </ListToolbar>

      {isLoading ? <ModuleLoader /> : loadError ? (
        <LoadError title="No pudimos cargar los roles" message={loadError} onRetry={() => void load()} />
      ) : visibleRoles.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          variant="inset"
          title={query ? 'No hay roles con esa búsqueda' : 'Aún no hay roles'}
          action={query && <Button size="sm" variant="outline" onClick={() => setSearch('')}>Limpiar búsqueda</Button>}
        />
      ) : (
        <ul
          aria-label="Listado de roles"
          className={cn(
            'grid min-w-0 gap-3',
            visibleRoles.length >= 2 && '@min-[580px]:grid-cols-2',
            visibleRoles.length >= 3 && '@min-[940px]:grid-cols-3',
          )}
        >
          {visibleRoles.map((role) => {
            const areas = [...new Set(role.permissions.map((permission) => permission.split('.')[0]))];
            return (
              <li key={role.id} className="flex min-w-0">
                <Card shadow="e1" className={cn('flex w-full min-w-0 flex-col gap-3 p-3 sm:p-4', role.isArchived && 'bg-surface-muted')}>
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-card bg-brand-50 text-brand-700 ring-1 ring-brand-100">
                      {role.isProtected ? <Lock aria-hidden="true" className="size-4" /> : <ShieldCheck aria-hidden="true" className="size-4" />}
                    </span>
                    <div className="min-w-0">
                      <h2 className="wrap-anywhere text-base leading-tight font-extrabold text-ink">{role.name}</h2>
                      <p className="mt-0.5 wrap-anywhere font-mono text-xs text-ink-muted">{role.code}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Badge variant="neutral" className="tabular-nums">{role.userCount} {role.userCount === 1 ? 'usuario' : 'usuarios'}</Badge>
                    {role.isProtected ? <Badge variant="accent">Protegido</Badge> : role.isSystem && <Badge variant="neutral">Del sistema</Badge>}
                    {role.isArchived && <Badge variant="outline">Archivado</Badge>}
                  </div>

                  {role.description && <CardDescription className="wrap-anywhere">{role.description}</CardDescription>}
                  <div className="min-w-0 rounded-field border border-line bg-surface-muted/55 p-2.5">
                    <p className="text-xs font-bold text-ink">
                      {role.permissions.length === 0
                        ? 'Sin acceso al panel'
                        : `${role.permissions.length} ${role.permissions.length === 1 ? 'permiso' : 'permisos'} en ${areas.length} ${areas.length === 1 ? 'área' : 'áreas'}`}
                    </p>
                    {areas.length > 0 && (
                      <div className="mt-1.5 flex min-w-0 flex-wrap gap-1">
                        {areas.slice(0, 5).map((area) => <Badge key={area} variant="outline" className="min-w-0 wrap-anywhere">{area}</Badge>)}
                        {areas.length > 5 && <Badge variant="neutral">+{areas.length - 5} áreas</Badge>}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Badge variant={RISK_TONES[role.security.level]}>{role.security.level === 'NONE' ? RISK_LABELS.NONE : `Riesgo ${RISK_LABELS[role.security.level].toLowerCase()}`}</Badge>
                    {role.security.requiresBranch && <Badge variant="brand"><MapPin aria-hidden="true" className="size-3 shrink-0" />Requiere sucursal</Badge>}
                  </div>
                  {role.security.reasons.length > 0 && <p className="wrap-anywhere text-xs text-amber-800">{role.security.reasons.join(' · ')}</p>}

                  {canManage && (!role.isArchived || isSuperAdmin) && (
                    <div className="mt-auto flex min-w-0 flex-wrap items-center gap-2 border-t border-line pt-2.5">
                      {role.isArchived ? (
                        <Button size="sm" variant="outline" onClick={() => void handleRestore(role)} sx={{ minHeight: 44 }}>Restaurar rol</Button>
                      ) : (
                        <>
                          {role.isProtected ? (
                            <p className="min-w-0 flex-1 text-xs text-ink-muted">Permisos protegidos. Puedes crear una copia.</p>
                          ) : (
                            <Button size="sm" variant="outline" onClick={() => openEdit(role)} sx={{ minHeight: 44 }}>Editar permisos</Button>
                          )}
                          <Button
                            size="sm" variant="ghost" onClick={() => openClone(role)}
                            aria-label={`Clonar el rol ${role.name}`} title="Clonar rol" sx={{ minHeight: 44, minWidth: 44 }}
                          >
                            <Copy aria-hidden="true" className="size-4" />
                          </Button>
                          {!role.isSystem && !role.isProtected && (
                            <Button
                              size="sm" variant="ghost" isLoading={deletingId === role.id} onClick={() => void handleDelete(role)}
                              aria-label={`Archivar el rol ${role.name}`} title="Archivar rol" sx={{ minHeight: 44, minWidth: 44 }}
                            >
                              <Trash2 aria-hidden="true" className="size-4" />
                            </Button>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      {!isLoading && !loadError && (
        <details className="group min-w-0 rounded-card border border-line bg-surface shadow-e1">
          <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-2 rounded-card px-3 text-sm font-bold text-ink focus-visible:outline-2 focus-visible:outline-brand-600 [&::-webkit-details-marker]:hidden">
            <span className="flex items-center gap-2"><BarChart3 aria-hidden="true" className="size-4 shrink-0 text-brand-700" />Resumen de seguridad</span>
            <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-ink-muted group-open:rotate-180" />
          </summary>
          <OperationsMetricStrip
            layout="grid"
            className="grid-cols-2 border-t border-line p-3 @min-[560px]:grid-cols-4"
            ariaLabel="Indicadores de seguridad"
            metrics={[
              { label: 'Roles configurados', value: roles.length, icon: ShieldCheck },
              { label: 'Asignaciones de rol', value: roles.reduce((total, role) => total + role.userCount, 0), icon: Users },
              { label: 'Permisos disponibles', value: groups.reduce((total, group) => total + group.permissions.length, 0), icon: KeyRound },
              { label: 'Roles protegidos', value: roles.filter((role) => role.isProtected).length, icon: Lock },
            ]}
          />
        </details>
      )}

      <Modal
        isOpen={isCreating || editing !== null}
        onClose={closeModal}
        title={isCreating ? 'Crear rol' : `Permisos de ${editing?.name ?? ''}`}
        description={
          isSuperAdmin
            ? undefined
            : 'Puedes otorgar los permisos que ya tienes asignados.'
        }
        icon={ShieldCheck}
        eyebrow="Control de acceso"
        maxWidth="lg"
        density="compact"
        contentLayout="sections"
        disableBackdropClose
        actions={<><Button variant="outline" disabled={isSaving} onClick={closeModal}>Cancelar</Button><Button isLoading={isSaving} disabled={selectedMissingDependencies.length > 0} onClick={() => void handleSave()}>{isCreating ? 'Crear rol' : 'Guardar permisos'}</Button></>}
      >
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
          {editing && (editing.userCount > 0 || impactLoading || impact) && (
            <FormSection title="Impacto actual" icon={Eye} density="compact" headingLevel={2}>
              {editing.userCount > 0 && (
                <div className="mb-3 flex items-start gap-2 rounded-field border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                  <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                  <p>Los cambios se aplicarán a {editing.userCount} {editing.userCount === 1 ? 'usuario' : 'usuarios'} con este rol.</p>
                </div>
              )}
              {impactLoading ? <p role="status" className="text-xs text-ink-muted">Consultando usuarios y sucursales…</p> : impact && (
                <>
                  <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {[
                      ['Usuarios activos', impact.activeUsers],
                      ['Asignaciones', impact.assignments],
                      ['Alcances globales', impact.globalAssignments],
                      ['Cambios recientes', impact.audit.length],
                    ].map(([label, value]) => (
                      <div key={label} className="min-w-0 rounded-field bg-surface-muted p-2.5">
                        <dt className="wrap-anywhere text-xs text-ink-muted">{label}</dt>
                        <dd className="wrap-anywhere text-lg font-extrabold text-ink tabular-nums">{value}</dd>
                      </div>
                    ))}
                  </dl>
                  {impact.users.length > 0 && (
                    <details className="mt-3">
                      <summary className="cursor-pointer text-sm font-semibold text-brand-700">Ver usuarios afectados</summary>
                      <ul className="mt-2 grid gap-1 text-xs text-ink-muted">
                        {impact.users.map((user) => (
                          <li key={user.id} className="flex flex-wrap justify-between gap-2">
                            <span className="min-w-0 flex-1 wrap-anywhere">{user.name} · {user.branches.length ? user.branches.join(', ') : 'alcance global'}</span>
                            <span>{user.status}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </>
              )}
            </FormSection>
          )}

          <FormSection title="Datos del rol" icon={ShieldCheck} density="compact" headingLevel={2}>
            <div className="grid min-w-0 gap-3">
              <FormGrid maxColumns={2}>
                <Input
                  label="Nombre"
                  value={form.name}
                  onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                  placeholder="Editor de pastelería"
                />
                {isCreating && (
                  <Input
                    label="Código"
                    value={form.code}
                    onChange={(event) => setForm((current) => ({ ...current, code: event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') }))}
                    placeholder="pastelero_editor"
                    hint="Minúsculas, números y guion bajo."
                  />
                )}
              </FormGrid>
              <Input
                label="Descripción"
                value={form.description}
                onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
              />
              <Input
                label="Motivo del cambio"
                value={form.reason}
                onChange={(event) => setForm((current) => ({ ...current, reason: event.target.value }))}
                hint="Se guarda en la bitácora."
              />
            </div>
          </FormSection>

          <FormSection title="Permisos del rol" icon={KeyRound} density="compact" headingLevel={2}>
            <div className="flex min-w-0 flex-wrap gap-1.5">
              <Badge variant={RISK_TONES[selectedRiskLevel]}>
                {selectedRiskLevel === 'NONE' ? RISK_LABELS.NONE : `Riesgo resultante · ${RISK_LABELS[selectedRiskLevel]}`}
              </Badge>
              {selectedBranchScoped && <Badge variant="brand"><MapPin aria-hidden="true" className="size-3.5" />Requiere alcance por sucursal</Badge>}
            </div>
            {selectedMissingDependencies.length > 0 && (
              <p className="mt-2 flex items-start gap-2 text-xs text-red-700">
                <AlertOctagon aria-hidden="true" className="size-4 shrink-0" />
                <span className="min-w-0 wrap-anywhere">Permisos base pendientes · {selectedMissingDependencies.join(', ')}</span>
              </p>
            )}
            {selectedConflictReasons.length > 0 && <p className="mt-2 wrap-anywhere text-xs text-amber-800">Revisar separación de funciones · {selectedConflictReasons.join(' · ')}</p>}

            <div className="mt-3 grid min-w-0 gap-4 sm:max-h-72 sm:overflow-y-auto">
              {groups.map((group) => (
                <fieldset key={group.module} className="min-w-0">
                  <legend className="mb-1.5 text-xs font-bold text-ink-muted">{group.label}</legend>
                  <div className="grid min-w-0 gap-1">
                    {group.permissions.map((permission) => {
                      const canGrant = isSuperAdmin || ownPermissions.includes(permission.code);
                      return (
                        <label
                          key={permission.code}
                          className={cn(
                            'flex min-h-[44px] min-w-0 cursor-pointer items-start gap-2 rounded-field border border-line p-2.5 text-sm hover:bg-surface-muted',
                            !canGrant && 'cursor-not-allowed opacity-40',
                          )}
                        >
                          <input
                            aria-label={permission.label}
                            type="checkbox"
                            disabled={!canGrant}
                            checked={selected.has(permission.code)}
                            onChange={() => toggle(permission.code)}
                            className="mt-0.5 size-4 shrink-0 accent-brand-600"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-1.5">
                              <span className="min-w-0 wrap-anywhere font-medium text-ink">{permission.label}</span>
                              {permission.risk !== 'NORMAL' && <Badge variant={RISK_TONES[permission.risk]}>{RISK_LABELS[permission.risk]}</Badge>}
                              {permission.scope === 'BRANCH' && <span title="Alcance por sucursal"><MapPin aria-hidden="true" className="size-3.5 shrink-0 text-brand-700" /><span className="sr-only">Alcance por sucursal</span></span>}
                            </span>
                            <code className="block wrap-anywhere text-xs text-ink-muted">{permission.code}</code>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              ))}
            </div>
            {!isCreating && selected.size === 0 && <p className="mt-3 text-xs text-ink-muted">Quitar todos los permisos revoca el acceso al panel de quienes tengan este rol.</p>}
          </FormSection>
        </div>
      </Modal>
    </div>
  );
};

export default RolesPage;
