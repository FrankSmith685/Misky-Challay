import { Table, Tbody, Td, Th, Thead, Tr } from '@components/ui/Table';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ChefHat,
  ChevronDown,
  ClipboardList,
  Clock3,
  CreditCard,
  Download,
  MapPin,
  MoreHorizontal,
  PackageSearch,
  Palette,
  ShieldCheck,
  ShoppingCart,
  Truck,
  Users,
  XCircle,
} from 'lucide-react';
import { Card } from '@components/ui/Card';
import { Button } from '@components/ui/Button';
import { Badge } from '@components/ui/Badge';
import { Checkbox } from '@components/ui/Checkbox';
import { Dropdown } from '@components/ui/Dropdown';
import { useConfirm } from '@components/ui/ConfirmDialog';
import { FormGrid, FormSection } from '@components/ui/FormSection';
import { Input } from '@components/ui/Input';
import { Modal } from '@components/ui/Modal';
import { ResponsiveSectionNav } from '@components/ui/ResponsiveSectionNav';
import { Select, SelectOption } from '@components/ui/Select';
import { Textarea } from '@components/ui/Textarea';
import { AdminPageHeader } from '@features/admin/components/AdminPageHeader';
import { AdminHeaderRefreshButton } from '@features/admin/components/AdminHeaderControls';
import { ModuleLoader } from '@components/common/PageLoader';
import { LoadError } from '@components/common/LoadError';
import { EmptyState } from '@components/common/EmptyState';
import { getApiErrorMessage } from '@services/api/client';
import { ROUTES } from '@constants/routes';
import { usePermissions } from '@hooks/usePermissions';
import { cn } from '@lib/cn';
import toast from '@components/mui/MuiToast';
import { accessApi, type StaffRow, type TeamsOverview } from '../services/access.service';

const ICONS = {
  direccion: ShieldCheck,
  ventas: ShoppingCart,
  produccion: ChefHat,
  abastecimiento: Truck,
  diseno: Palette,
  soporte: Users,
} as const;

const HEALTH_META = {
  READY: { label: 'Listo', variant: 'success' as const, icon: CheckCircle2 },
  REVIEW: { label: 'Requiere revisión', variant: 'warning' as const, icon: AlertTriangle },
  EMPTY: { label: 'Sin cobertura', variant: 'danger' as const, icon: XCircle },
};

const AVAILABILITY_LABEL = { AVAILABLE: 'Disponible', AWAY: 'Ausente', UNAVAILABLE: 'No disponible' } as const;
const EMPTY_ASSIGNMENT = { userId: '', branchId: '', responsibility: 'PRIMARY' as 'PRIMARY' | 'BACKUP', reason: '' };
const TEAM_SECTIONS = [{ items: [
  { value: 'teams', label: 'Equipos', icon: Users },
  { value: 'coverage', label: 'Cobertura por sucursal', icon: MapPin },
  { value: 'access', label: 'Gobierno de accesos', icon: ShieldCheck },
] }];
type TeamRow = TeamsOverview['teams'][number];

const metricRows = (metrics: TeamsOverview['metrics']) => [
  { label: 'Pedidos abiertos', value: metrics.pendingOrders, icon: ClipboardList, route: ROUTES.adminOrders },
  { label: 'Tickets en cocina', value: metrics.openKitchenTickets, icon: ChefHat, route: ROUTES.adminKitchen },
  { label: 'Repartos sin asignar', value: metrics.unassignedDeliveries, icon: Truck, route: ROUTES.adminDelivery },
  { label: 'Pagos pendientes', value: metrics.pendingPayments, icon: CreditCard, route: ROUTES.adminDirectPayments },
  { label: 'Compras pendientes', value: metrics.pendingPurchases, icon: PackageSearch, route: ROUTES.adminProcurement },
  { label: 'Reclamos abiertos', value: metrics.openComplaints, icon: AlertTriangle, route: ROUTES.adminComplaints },
];

function TeamCard({ team, branchNames, actions, onRemove }: {
  team: TeamRow;
  branchNames: ReadonlyMap<number, string>;
  actions?: ReactNode;
  onRemove?: (assignmentId: number) => void;
}) {
  const Icon = ICONS[team.key as keyof typeof ICONS] ?? Users;
  const health = HEALTH_META[team.health];
  const HealthIcon = health.icon;
  const facts = [
    { label: 'Activos', value: team.activeMembers },
    { label: 'Sin sucursal', value: team.noBranchScope },
    { label: 'Globales', value: team.globalScope },
  ];

  return (
    <Card role="listitem" shadow="none" className={cn('flex min-w-0 flex-col gap-2.5 p-3 @min-[720px]:p-4', team.activeMembers > 0 && 'border-brand-200')}>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="grid size-8 shrink-0 place-items-center rounded-field bg-brand-50 text-brand-700">
            <Icon aria-hidden="true" className="size-4" />
          </span>
          <h3 className="min-w-0 text-sm font-extrabold wrap-anywhere text-ink sm:text-base">{team.name}</h3>
        </div>
        <Badge variant={health.variant}><HealthIcon aria-hidden="true" size={13} />{health.label}</Badge>
      </div>

      <dl className="grid min-w-0 grid-cols-3 gap-1.5 rounded-field bg-brand-50/60 px-2.5 py-2">
        {facts.map(({ label, value }) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-ink-muted">{label}</dt>
            <dd className="text-base font-extrabold wrap-anywhere tabular-nums text-ink">{value}</dd>
          </div>
        ))}
      </dl>

      <details className="group min-w-0 border-t border-line pt-0.5">
        <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-2 rounded-field text-sm font-semibold text-brand-800 focus-visible:outline-2 focus-visible:outline-brand-600 [&::-webkit-details-marker]:hidden">
          Integrantes y responsables
          <ChevronDown aria-hidden="true" className="size-4 shrink-0 group-open:rotate-180" />
        </summary>
        <div className="grid min-w-0 gap-3 pb-2 text-xs text-ink-muted">
          {team.description && <p className="leading-relaxed wrap-anywhere">{team.description}</p>}
          <div className="flex min-w-0 flex-wrap gap-1.5">
            {team.roles.length ? team.roles.map((role) => <Badge key={role.id} variant="outline" className="min-w-0 wrap-anywhere">{role.name}</Badge>) : 'Rol pendiente de crear'}
          </div>
          <p>Permisos efectivos del equipo {new Set(team.roles.flatMap((role) => role.permissions)).size}</p>
          {team.issues.length > 0 && (
            <ul className="grid gap-1 rounded-field bg-amber-50 p-2.5 text-amber-900">
              {team.issues.map((issue) => (
                <li key={issue} className="flex min-w-0 gap-1.5 wrap-anywhere"><AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />{issue}</li>
              ))}
            </ul>
          )}

          <div className="min-w-0 rounded-field border border-line bg-surface-muted p-2.5">
            <h4 className="font-semibold text-ink">Responsables vigentes</h4>
            {team.responsibilities.length ? (
              <ul className="mt-2 grid gap-2">
                {team.responsibilities.map((assignment) => (
                  <li key={assignment.id} className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
                    <span className="min-w-0 wrap-anywhere">
                      {assignment.responsibility === 'PRIMARY' ? 'Principal' : 'Reemplazo'} · {assignment.userName}
                      {' · '}{assignment.branchId ? branchNames.get(assignment.branchId) ?? `Sucursal #${assignment.branchId}` : 'Global'}
                    </span>
                    <span className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={assignment.availability === 'AVAILABLE' ? 'success' : 'warning'}>{AVAILABILITY_LABEL[assignment.availability]}</Badge>
                      {onRemove && (
                        <Button size="sm" variant="ghost" className="text-red-700" aria-label={`Retirar responsabilidad de ${assignment.userName}`} onClick={() => onRemove(assignment.id)}>
                          Retirar
                        </Button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-1">Todavía no hay responsables asignados.</p>}
          </div>

          <div className="min-w-0">
            <h4 className="font-semibold text-ink">Integrantes</h4>
            {team.members.length ? (
              <ul className="mt-2 grid gap-2">
                {team.members.map((member) => (
                  <li key={member.id} className="flex min-w-0 items-start justify-between gap-2">
                    <div className="min-w-0 wrap-anywhere">
                      <strong className="block text-ink">{member.name}</strong>
                      <span>{member.roles.join(', ')} · {member.globalScope ? 'Alcance global' : member.branchIds.length === 1 ? '1 sucursal' : member.branchIds.length ? `${member.branchIds.length} sucursales` : 'Sin sucursal'}</span>
                    </div>
                    {member.mustChangePassword && <Badge variant="warning">Revisar</Badge>}
                  </li>
                ))}
              </ul>
            ) : <p className="mt-1">No hay integrantes operativos activos.</p>}
          </div>
        </div>
      </details>

      <div className="mt-auto flex min-w-0 flex-wrap items-center gap-2 border-t border-line pt-2">
        <Button component="a" href={team.route} variant="outline" size="sm" leftIcon={<ArrowRight aria-hidden="true" size={15} />} sx={{ minHeight: 44 }}>
          Abrir estación
        </Button>
        {actions}
      </div>
    </Card>
  );
}

const TeamsPage = () => {
  const { isSuperAdmin } = usePermissions();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const [section, setSection] = useState('teams');
  const [overview, setOverview] = useState<TeamsOverview | null>(null);
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState<number | null>(null);
  const [editingTeamId, setEditingTeamId] = useState<number | null>(null);
  const [teamDraft, setTeamDraft] = useState({ name: '', description: '', route: '', roleCodes: '', branchRequired: false, minimumPerBranch: 0 });
  const [assignmentDraft, setAssignmentDraft] = useState(EMPTY_ASSIGNMENT);
  const [savingTeam, setSavingTeam] = useState(false);
  const [savingAssignment, setSavingAssignment] = useState(false);
  const [removingAssignment, setRemovingAssignment] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [summary, staffRows] = await Promise.all([accessApi.teamsOverview(), accessApi.staff()]);
      setOverview(summary);
      setStaff(staffRows.filter((person) => person.status === 'ACTIVE' && !person.archivedAt));
    } catch (loadError) {
      setError(getApiErrorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, []);

  const startAssignment = (teamId: number) => {
    setSelectedTeamId(teamId);
    setAssignmentDraft(EMPTY_ASSIGNMENT);
  };

  const startTeamEdit = (team: TeamRow) => {
    if (!team.id) return;
    setEditingTeamId(team.id);
    setTeamDraft({ name: team.name, description: team.description, route: team.route, roleCodes: team.roleCodes.join(', '), branchRequired: team.branchRequired, minimumPerBranch: team.minimumPerBranch });
  };

  const saveTeam = async (team: TeamRow) => {
    if (savingTeam) return;
    if (!team.id || !teamDraft.name.trim() || !teamDraft.route.trim()) {
      toast.error('Completa el nombre y la estación del equipo');
      return;
    }
    setSavingTeam(true);
    try {
      await accessApi.updateTeam(team.id, {
        name: teamDraft.name.trim(),
        description: teamDraft.description.trim() || null,
        route: teamDraft.route.trim(),
        roleCodes: teamDraft.roleCodes.split(',').map((code) => code.trim()).filter(Boolean),
        branchRequired: teamDraft.branchRequired,
        minimumPerBranch: teamDraft.branchRequired ? Math.max(1, teamDraft.minimumPerBranch) : 0,
      });
      toast.success('Equipo actualizado');
      setEditingTeamId(null);
      await load();
    } catch (saveError) {
      toast.error(getApiErrorMessage(saveError));
    } finally {
      setSavingTeam(false);
    }
  };

  const saveAssignment = async (team: TeamRow) => {
    if (savingAssignment) return;
    if (!team.id || !assignmentDraft.userId) {
      toast.error('Selecciona un responsable');
      return;
    }
    if (team.branchRequired && !assignmentDraft.branchId) {
      toast.error('Selecciona la sucursal que cubrirá');
      return;
    }
    setSavingAssignment(true);
    try {
      await accessApi.createTeamAssignment(team.id, {
        userId: Number(assignmentDraft.userId),
        branchId: assignmentDraft.branchId ? Number(assignmentDraft.branchId) : null,
        responsibility: assignmentDraft.responsibility,
        availability: 'AVAILABLE',
        effectiveUntil: null,
        reason: assignmentDraft.reason.trim() || null,
      });
      toast.success('Responsable asignado');
      setSelectedTeamId(null);
      await load();
    } catch (saveError) {
      toast.error(getApiErrorMessage(saveError));
    } finally {
      setSavingAssignment(false);
    }
  };

  const removeAssignment = async (teamId: number, assignmentId: number) => {
    if (removingAssignment) return;
    const { confirmed } = await confirm({
      title: '¿Retirar esta responsabilidad vigente?',
      message: 'Se eliminará esta asignación del listado de responsables del equipo.',
      confirmLabel: 'Retirar responsabilidad',
      tone: 'danger',
    });
    if (!confirmed) return;
    setRemovingAssignment(true);
    try {
      await accessApi.removeTeamAssignment(teamId, assignmentId);
      toast.success('Responsabilidad retirada');
      await load();
    } catch (removeError) {
      toast.error(getApiErrorMessage(removeError));
    } finally {
      setRemovingAssignment(false);
    }
  };

  const exportCoverage = () => {
    if (!overview) return;
    const header = ['Sucursal', ...overview.teams.map((team) => team.name)];
    const rows = overview.branches.map((branch) => [branch.name, ...overview.teams.map((team) => {
      const cell = branch.teams.find((row) => row.teamKey === team.key);
      return cell?.covered ? `${cell.people}` : `${cell?.people ?? 0}/${cell?.minimum ?? 0} REVISAR`;
    })]);
    const csv = [header, ...rows].map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `cobertura-equipos-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !overview) return <ModuleLoader />;

  const busy = loading || savingTeam || savingAssignment || removingAssignment;
  const header = (
    <AdminPageHeader
      className="mb-0"
      eyebrow="Administración"
      title="Equipos y accesos"
      icon={Users}
      action={!error && overview && (
        <AdminHeaderRefreshButton label="Actualizar resumen" disabled={busy} isLoading={loading} onClick={() => void load()} />
      )}
    />
  );
  if (error || !overview) {
    return (
      <div className="grid min-w-0 gap-4">
        {header}
        <LoadError title="No pudimos cargar los equipos" message={error ?? 'No se pudo cargar el resumen de equipos'} onRetry={load} />
      </div>
    );
  }

  const teams = [...overview.teams].sort((first, second) => Number(second.activeMembers > 0) - Number(first.activeMembers > 0));
  const staffedTeams = teams.filter((team) => team.activeMembers > 0).length;
  const branchNames = new Map(overview.branches.map(({ id, name }) => [id, name]));
  const missingCoverage = overview.branches.reduce((count, branch) => count + branch.teams.filter((team) => !team.covered).length, 0);
  const governance = overview.governance;
  const assignmentTeam = selectedTeamId === null ? undefined : teams.find((team) => team.id === selectedTeamId);
  const editingTeam = editingTeamId === null ? undefined : teams.find((team) => team.id === editingTeamId);

  const indicators = [
    { label: 'Personal operativo activo', value: governance.activeStaff, description: `Superadmins globales ${governance.superadmins}` },
    { label: 'Revisiones pendientes', value: governance.reviewAlerts, attention: governance.reviewAlerts > 0,
      description: `Bloqueados ${governance.blockedUsers} · Contraseñas pendientes ${governance.forcedPasswordUsers}` },
    { label: 'Superadmins sin MFA', value: governance.superadminsWithoutMfa, attention: governance.superadminsWithoutMfa > 0 },
    { label: 'Coberturas faltantes', value: missingCoverage, attention: missingCoverage > 0 },
  ];
  const accessAlerts = [
    { label: 'Usuarios sin acceso en 90 días', icon: Clock3, value: governance.dormantUsers },
    { label: 'Usuarios con alcance global', icon: ShieldCheck, value: governance.globalScopeUsers },
    { label: 'Usuarios sin equipo', icon: Users, value: governance.usersWithoutTeam.length },
    { label: 'Roles sin equipo', icon: ShieldCheck, value: governance.rolesWithoutTeam.length },
  ];

  return (
    <div className="@container grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 sm:gap-4">
      {header}

      <ResponsiveSectionNav
        variant="sidebar"
        label="Sección de equipos"
        navigationLabel="Secciones de equipos y accesos"
        value={section}
        groups={TEAM_SECTIONS}
        onChange={setSection}
      >
        <div className="@container grid min-w-0 gap-3 sm:gap-4">
          {section === 'teams' && (
            <>
              <details className="group min-w-0 rounded-card border border-line bg-surface">
                <summary className="flex box-border min-h-[44px] cursor-pointer list-none flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-card px-2.5 py-2 focus-visible:outline-2 focus-visible:outline-brand-600 [&::-webkit-details-marker]:hidden">
                  <span className="flex min-w-0 items-center gap-1.5 text-sm font-bold text-ink">
                    <BarChart3 aria-hidden="true" className="size-4 shrink-0 text-brand-700" />
                    <span>Resumen<span className="sr-only min-[360px]:not-sr-only"> operativo</span></span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Badge variant={staffedTeams ? 'brand' : 'neutral'}>{staffedTeams} con personal</Badge>
                    <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-ink-muted group-open:rotate-180" />
                  </span>
                </summary>
                <div className="grid min-w-0 gap-3 border-t border-line p-3">
                  <dl className="grid min-w-0 grid-cols-2 gap-2 @min-[720px]:grid-cols-4" aria-label="Indicadores de equipos">
                    {indicators.map(({ label, value, description, attention }) => (
                      <div key={label} className={cn('min-w-0 rounded-field p-2.5', attention ? 'bg-amber-50 text-amber-900' : 'bg-surface-muted text-ink')}>
                        <dt className="text-xs font-semibold wrap-anywhere">{label}</dt>
                        <dd className="mt-1 text-lg font-extrabold tabular-nums">{value}</dd>
                        {description && <dd className="mt-1 text-xs wrap-anywhere text-ink-muted">{description}</dd>}
                      </div>
                    ))}
                  </dl>
                  <h2 className="text-sm font-extrabold text-ink">Carga operativa actual</h2>
                  <div className="grid grid-cols-2 gap-2 @min-[620px]:grid-cols-3 @min-[1000px]:grid-cols-6">
                    {metricRows(overview.metrics).map(({ label, value, icon: Icon, route }) => (
                      <a key={label} href={route} className="grid min-w-0 gap-1 rounded-field border border-line bg-surface p-2.5 hover:border-brand-400 focus-visible:outline-2 focus-visible:outline-brand-600">
                        <Icon aria-hidden="true" className="size-4 text-brand-700" />
                        <strong className="text-lg tabular-nums text-ink">{value}</strong>
                        <span className="text-xs font-semibold wrap-anywhere text-brand-800">{label}</span>
                      </a>
                    ))}
                  </div>
                </div>
              </details>

              <FormSection title="Equipos" headingLevel={2} icon={Users} density="compact" className="min-w-0 p-3 [&>[data-ui-form-section-header]]:mb-3">
                {teams.length ? (
                  <div role="list" aria-label="Listado de equipos" className="grid min-w-0 gap-3 @min-[600px]:grid-cols-2 @min-[950px]:grid-cols-3">
                    {teams.map((team) => {
                      const teamId = team.id;
                      const canEditTeam = isSuperAdmin && teamId !== null;
                      return (
                        <TeamCard
                          key={team.key}
                          team={team}
                          branchNames={branchNames}
                          onRemove={canEditTeam && !busy ? (assignmentId) => void removeAssignment(teamId, assignmentId) : undefined}
                          actions={(
                            <Dropdown
                              align="right"
                              disabled={busy}
                              className="[&>button]:min-h-[44px] [&>button]:gap-1.5 [&>button]:px-2.5"
                              trigger={<><MoreHorizontal aria-hidden="true" className="size-4" /> Acciones<span className="sr-only"> de {team.name}</span></>}
                              items={[
                                ...(canEditTeam ? [
                                  { label: 'Asignar responsable', onClick: () => startAssignment(teamId) },
                                  { label: 'Editar equipo', onClick: () => startTeamEdit(team) },
                                ] : []),
                                { label: 'Gestionar accesos', onClick: () => navigate(ROUTES.adminUsers) },
                              ]}
                            />
                          )}
                        />
                      );
                    })}
                  </div>
                ) : <EmptyState variant="inset" title="Todavía no hay equipos" icon={Users} />}
              </FormSection>
            </>
          )}
          {section === 'coverage' && (
            <FormSection title="Cobertura por sucursal" headingLevel={2} icon={ShieldCheck} density="compact" className="min-w-0"
              description="Consulta el personal asignado y el mínimo que requiere cada equipo en la sucursal.">
              <div className="mb-3 flex justify-end">
                <Button variant="outline" size="sm" leftIcon={<Download size={16} aria-hidden="true" />} onClick={exportCoverage}>
                  Exportar cobertura
                </Button>
              </div>
              {overview.branches.length ? (
                <div className="min-w-0 overflow-x-auto rounded-card border border-line">
                  <Table framed={false} className="w-full min-w-[680px] text-left text-sm">
                    <caption className="sr-only">Matriz de cobertura de equipos por sucursal</caption>
                    <Thead>
                      <Tr className="border-b border-line bg-surface-muted text-xs uppercase tracking-wide text-ink-muted">
                        <Th scope="col" className="p-3">Sucursal</Th>
                        {overview.teams.map((team) => <Th scope="col" key={team.key} className="p-3">{team.name}</Th>)}
                      </Tr>
                    </Thead>
                    <Tbody>
                      {overview.branches.map((branch) => (
                        <Tr key={branch.id} className="border-b border-line last:border-0">
                          <Td className="p-3 font-semibold text-ink">{branch.name}</Td>
                          {overview.teams.map((team) => {
                            const cell = branch.teams.find(({ teamKey }) => teamKey === team.key);
                            return (
                              <Td key={team.key} className="p-3">
                                {cell?.covered ? (
                                  <span className="inline-flex items-center gap-1 text-brand-700"><CheckCircle2 aria-hidden="true" size={15} />{cell.people}</span>
                                ) : cell ? (
                                  <span className="inline-flex items-center gap-1 text-red-700"><XCircle aria-hidden="true" size={15} />{cell.people}/{cell.minimum}</span>
                                ) : '—'}
                              </Td>
                            );
                          })}
                        </Tr>
                      ))}
                    </Tbody>
                  </Table>
                </div>
              ) : <p className="text-sm text-ink-muted">No hay sucursales activas configuradas.</p>}
            </FormSection>
          )}
          {section === 'access' && (
            <div className="grid min-w-0 gap-3 @min-[720px]:grid-cols-2">
              <FormSection title="Gobierno de accesos" headingLevel={2} icon={ShieldCheck} density="compact">
                <dl className="grid gap-2 text-sm text-ink-muted">
                  {accessAlerts.map(({ label, icon: Icon, value }) => (
                    <div key={label} className="flex min-w-0 items-center justify-between gap-2 rounded-field bg-surface-muted px-2.5 py-2">
                      <dt className="flex min-w-0 items-center gap-2"><Icon aria-hidden="true" className="size-4 shrink-0 text-brand-700" />{label}</dt>
                      <dd><Badge variant={value ? 'warning' : 'neutral'} className="tabular-nums">{value}</Badge></dd>
                    </div>
                  ))}
                </dl>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button component="a" href={ROUTES.adminUsers} variant="outline" size="sm">Revisar usuarios</Button>
                  <Button component="a" href={ROUTES.adminRoles} variant="outline" size="sm">Revisar roles</Button>
                </div>
              </FormSection>
              <FormSection title="Reglas de operación" headingLevel={2} icon={ClipboardList} density="compact"
                description="El equipo organiza responsabilidades. Los roles controlan permisos y alcance.">
                <ul className="grid list-disc gap-2 pl-4 text-sm text-ink-muted">
                  <li>Ventas, cocina, compras y reparto deben tener sucursal asignada.</li>
                  <li>Los superadmins se contabilizan como gobierno global por separado de la cobertura de cada sucursal.</li>
                  <li>Gestiona las delegaciones temporales desde usuarios y roles para conservar su auditoría.</li>
                </ul>
              </FormSection>
            </div>
          )}
        </div>
      </ResponsiveSectionNav>

      <Modal
        isOpen={Boolean(assignmentTeam)}
        onClose={() => { if (!savingAssignment) setSelectedTeamId(null); }}
        title="Asignar responsable"
        description={assignmentTeam?.name}
        icon={Users}
        density="compact"
        disableBackdropClose
        actions={assignmentTeam && (
          <>
            <Button variant="outline" disabled={savingAssignment} onClick={() => setSelectedTeamId(null)}>Cancelar</Button>
            <Button isLoading={savingAssignment} onClick={() => void saveAssignment(assignmentTeam)}>Guardar responsable</Button>
          </>
        )}
      >
        <FormGrid maxColumns={2} minColumnWidth={180} className="gap-3">
          <Select label="Persona" disabled={savingAssignment} value={assignmentDraft.userId} onChange={(event) => setAssignmentDraft((current) => ({ ...current, userId: event.target.value }))}>
            {staff.map((person) => <SelectOption key={person.id} value={String(person.id)}>{[person.firstName, person.lastName].filter(Boolean).join(' ') || person.email}</SelectOption>)}
          </Select>
          <Select label="Responsabilidad" disabled={savingAssignment} value={assignmentDraft.responsibility} onChange={(event) => setAssignmentDraft((current) => ({ ...current, responsibility: event.target.value === 'BACKUP' ? 'BACKUP' : 'PRIMARY' }))}>
            <SelectOption value="PRIMARY">Principal</SelectOption>
            <SelectOption value="BACKUP">Reemplazo</SelectOption>
          </Select>
          <Select label="Sucursal" disabled={savingAssignment} value={assignmentDraft.branchId} onChange={(event) => setAssignmentDraft((current) => ({ ...current, branchId: event.target.value }))}>
            {!assignmentTeam?.branchRequired && <SelectOption value="">Global</SelectOption>}
            {overview.branches.map((branch) => <SelectOption key={branch.id} value={String(branch.id)}>{branch.name}</SelectOption>)}
          </Select>
          <Input label="Motivo (opcional)" disabled={savingAssignment} value={assignmentDraft.reason}
            onChange={(event) => setAssignmentDraft((current) => ({ ...current, reason: event.target.value }))} />
        </FormGrid>
      </Modal>

      <Modal
        isOpen={Boolean(editingTeam)}
        onClose={() => { if (!savingTeam) setEditingTeamId(null); }}
        title="Editar equipo"
        description={editingTeam?.name}
        icon={Palette}
        density="compact"
        disableBackdropClose
        actions={editingTeam && (
          <>
            <Button variant="outline" disabled={savingTeam} onClick={() => setEditingTeamId(null)}>Cancelar</Button>
            <Button isLoading={savingTeam} onClick={() => void saveTeam(editingTeam)}>Guardar cambios</Button>
          </>
        )}
      >
        <div className="grid min-w-0 gap-3">
          <Input label="Nombre" disabled={savingTeam} value={teamDraft.name} onChange={(event) => setTeamDraft((current) => ({ ...current, name: event.target.value }))} />
          <Textarea label="Descripción" rows={2} disabled={savingTeam} value={teamDraft.description} onChange={(event) => setTeamDraft((current) => ({ ...current, description: event.target.value }))} />
          <Input label="Estación o ruta" disabled={savingTeam} value={teamDraft.route} onChange={(event) => setTeamDraft((current) => ({ ...current, route: event.target.value }))} />
          <Input label="Códigos de rol" hint="Separa los códigos con comas." disabled={savingTeam} value={teamDraft.roleCodes}
            onChange={(event) => setTeamDraft((current) => ({ ...current, roleCodes: event.target.value }))} />
          <Checkbox label="Requiere cobertura por sucursal" disabled={savingTeam} checked={teamDraft.branchRequired}
            onChange={(event) => setTeamDraft((current) => ({ ...current, branchRequired: event.target.checked }))} />
          {teamDraft.branchRequired && (
            <Input label="Mínimo por sucursal" type="number" min={1} max={100} disabled={savingTeam} value={teamDraft.minimumPerBranch}
              onChange={(event) => setTeamDraft((current) => ({ ...current, minimumPerBranch: Number(event.target.value) }))} />
          )}
        </div>
      </Modal>
    </div>
  );
};

export default TeamsPage;
