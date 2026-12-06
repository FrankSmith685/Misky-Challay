import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { geoApi } from '@features/geo/services/geo.service';
import type { Branch } from '@features/geo/types';
import { getApiErrorMessage } from '@services/api/client';
import { usePermissions } from '@/hooks/usePermissions';

const STORAGE_KEY = 'verde-bowl.admin.active-branch';
const GLOBAL_SCOPE_KEY = 'verde-bowl.admin.dashboard.scope';

interface UseActiveBranchOptions {
  /** Permite que una vista global del superadmin no seleccione una sucursal. */
  allowAll?: boolean;
}

/**
 * Resuelve la cocina activa respetando las sucursales asignadas al usuario.
 *
 * El error de carga se DEVUELVE, no se traga. Antes un `.catch(() => setAllBranches([]))`
 * dejaba `branchId = null` y la pantalla de Cocina fabricaba un tablero vacio en el
 * cliente sin llegar a llamar al servidor: "Cocina al dia · No hay pedidos
 * pendientes" cuando lo que fallaba era la red. Con `branchesError` la pantalla
 * puede pintar LoadError y ofrecer `reloadBranches`.
 */
export const useActiveBranch = ({ allowAll = false }: UseActiveBranchOptions = {}) => {
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const requestedBranchQuery = new URLSearchParams(search).get('branchId') ?? '';
  const appliedQuery = useRef<string | null>(null);
  const { branchIds, isSuperAdmin, roles } = usePermissions();
  const requiresBranchAssignment = roles.includes('admin') && !isSuperAdmin;
  const [allBranches, setAllBranches] = useState<Branch[]>([]);
  const [branchId, setBranchIdState] = useState<number | null>(() => {
    if (allowAll && localStorage.getItem(GLOBAL_SCOPE_KEY) === 'ALL') return null;
    const stored = Number(localStorage.getItem(STORAGE_KEY));
    return Number.isInteger(stored) && stored > 0 ? stored : null;
  });
  const [isLoadingBranches, setIsLoadingBranches] = useState(true);
  const [branchesError, setBranchesError] = useState<string | null>(null);
  const [branchNotice, setBranchNotice] = useState<string | null>(null);

  const reloadBranches = useCallback(async () => {
    setIsLoadingBranches(true);
    try {
      setAllBranches(await geoApi.getBranches());
      setBranchesError(null);
    } catch (error) {
      setAllBranches([]);
      setBranchesError(getApiErrorMessage(error));
    } finally {
      setIsLoadingBranches(false);
    }
  }, []);

  useEffect(() => {
    void reloadBranches();
  }, [reloadBranches]);

  const branches = useMemo(
    () =>
      isSuperAdmin || (!requiresBranchAssignment && branchIds.length === 0)
        ? allBranches
        : allBranches.filter((branch) => branchIds.includes(branch.id)),
    [allBranches, branchIds, isSuperAdmin, requiresBranchAssignment],
  );

  useEffect(() => {
    // La lista inicial vacía todavía está cargando: no invalida la sede guardada.
    // Un fallo de red tampoco cambia la elección que se recuperará al reintentar.
    if (isLoadingBranches || branchesError || branchNotice) return;
    if (branches.length === 0) {
      setBranchIdState(null);
      if (!isLoadingBranches && requiresBranchAssignment) {
        setBranchNotice('Tu cuenta de administrador todavía no tiene una sucursal asignada. Pide al superadmin que configure tu alcance.');
      }
      return;
    }
    if (allowAll && branchId === null) return;
    if (!branchId || !branches.some((branch) => branch.id === branchId)) {
      setBranchIdState(branches[0].id);
      localStorage.setItem(STORAGE_KEY, String(branches[0].id));
      if (allowAll) localStorage.setItem(GLOBAL_SCOPE_KEY, 'BRANCH');
    }
  }, [allowAll, branchId, branches, branchesError, branchNotice, isLoadingBranches, requiresBranchAssignment]);

  const updateBranchQuery = (next: number | null) => {
    const params = new URLSearchParams(search);
    if (!params.has('branchId')) return;
    if (next === null) params.delete('branchId'); else params.set('branchId', String(next));
    // Evita que una recarga restaure la sede anterior de un enlace compartido.
    navigate({ pathname, search: params.toString(), hash }, { replace: true });
  };

  const setBranchId = (next: number) => {
    if (!branches.some((branch) => branch.id === next)) return;
    setBranchNotice(null);
    setBranchIdState(next);
    localStorage.setItem(STORAGE_KEY, String(next));
    // Una elección explícita también se conserva desde Cocina, POS u otra vista
    // que exige sede. Elegir una sede automáticamente no reemplaza el alcance global.
    localStorage.setItem(GLOBAL_SCOPE_KEY, 'BRANCH');
    updateBranchQuery(next);
  };

  const setGlobalScope = () => {
    if (!allowAll) return;
    setBranchNotice(null);
    setBranchIdState(null);
    localStorage.setItem(GLOBAL_SCOPE_KEY, 'ALL');
    updateBranchQuery(null);
  };

  useEffect(() => {
    if (isLoadingBranches || branchesError || appliedQuery.current === requestedBranchQuery) return;
    appliedQuery.current = requestedBranchQuery;
    const requested = Number(requestedBranchQuery);
    setBranchNotice(null);
    if (requested > 0 && branches.some((branch) => branch.id === requested)) {
      setBranchIdState(requested);
      localStorage.setItem(STORAGE_KEY, String(requested));
      localStorage.setItem(GLOBAL_SCOPE_KEY, 'BRANCH');
    } else if (requested > 0) {
      setBranchNotice('El aviso corresponde a una sucursal a la que no tienes acceso o que ya no está disponible. Selecciona una sucursal autorizada.');
      setBranchIdState(null);
    }
  }, [branches, branchesError, isLoadingBranches, requestedBranchQuery]);

  return {
    branchId: branchNotice ? null : branchId,
    branches,
    setBranchId,
    setGlobalScope,
    isLoadingBranches,
    /** Mensaje del fallo al cargar las cocinas. Null si todo fue bien. */
    branchesError: branchesError ?? branchNotice,
    /** Reintento para el boton de LoadError. */
    reloadBranches,
  };
};
