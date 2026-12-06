import { useEffect, useRef, useState } from 'react';
import Autocomplete from '@mui/material/Autocomplete';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import TextField from '@mui/material/TextField';
import { Building2, MapPin, Navigation, Search } from 'lucide-react';
import toast from '@components/mui/MuiToast';
import { stackedFieldAppearance } from '@components/ui/fieldAppearance';
import { useDebounce } from '@hooks/useDebounce';
import { getApiErrorMessage } from '@services/api/client';
import { geoApi } from '../services/geo.service';
import type { AddressSuggestion } from '../types';

interface AddressAutocompleteProps {
  value: string;
  onChange: (value: string) => void;
  onSelect: (suggestion: AddressSuggestion) => void;
  cityId: number | null;
  cityName?: string;
  districtId?: number | null;
  districtName?: string;
  departmentName?: string;
  provinceName?: string;
  ubigeoCode?: string | null;
  label?: string;
  placeholder?: string;
  searchHint?: string;
  maxLength?: number;
  error?: string;
  disabled?: boolean;
  requireDistrict?: boolean;
  size?: 'small' | 'medium';
  onSuggestions?: (query: string, suggestions: AddressSuggestion[]) => void;
}

const precisionLabel = (suggestion: AddressSuggestion) => {
  if (suggestion.precision === 'exact') return 'Número exacto';
  if (suggestion.precision === 'near') return 'Calle cercana';
  if (suggestion.source === 'context') return 'Ubicar en mapa';
  return 'Punto aproximado';
};

/**
 * Autocomplete compartido para cobertura, cuenta y checkout.
 * En checkout permite buscar por calle y distrito en un solo campo.
 */
export const AddressAutocomplete = ({
  value,
  onChange,
  onSelect,
  cityId,
  cityName,
  districtId,
  districtName,
  departmentName,
  provinceName,
  ubigeoCode,
  label = 'Dirección exacta',
  placeholder = 'Ej. Av. José Larco 345',
  searchHint = 'Escribe la calle y el distrito; selecciona una coincidencia para calcular el delivery.',
  maxLength,
  error,
  disabled = false,
  requireDistrict = true,
  size = 'medium',
  onSuggestions,
}: AddressAutocompleteProps) => {
  const [options, setOptions] = useState<AddressSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [searchError, setSearchError] = useState('');
  const debounced = useDebounce(value.trim(), 350);
  const requestId = useRef(0);
  const selectionRequest = useRef(0);
  const canSearch = !requireDistrict || Boolean(districtName);

  useEffect(() => {
    const currentRequest = ++requestId.current;
    setOptions([]);
    setSearchError('');
    if (!canSearch || disabled || debounced.length < 2) {
      setLoading(false);
      return;
    }

    setLoading(true);
    geoApi
      .addressSuggestions({
        query: debounced,
        cityId: cityId ?? undefined,
        districtId: districtId ?? undefined,
        department: departmentName,
        province: provinceName,
        district: districtName,
      })
      .then((rows) => {
        if (requestId.current !== currentRequest) return;
        setOptions(rows);
        onSuggestions?.(debounced, rows);
      })
      .catch(() => {
        if (requestId.current !== currentRequest) return;
        // La calle escrita sigue siendo válida aunque el proveedor de
        // sugerencias esté temporalmente fuera de servicio. Ofrecemos el
        // mismo destino manual que se confirma después en el mapa.
        setOptions([{
          id: `context-${debounced.toLowerCase().replace(/\s+/g, '-')}`,
          label: [debounced, districtName, cityName, 'Perú'].filter(Boolean).join(', '),
          line1: debounced,
          district: districtName ?? null,
          districtId: districtId ?? null,
          ubigeoCode: ubigeoCode ?? null,
          city: provinceName ?? cityName ?? null,
          province: provinceName ?? cityName ?? null,
          region: departmentName ?? null,
          postcode: null,
          latitude: null,
          longitude: null,
          source: 'context',
          precision: 'manual',
          hasHouseNumber: /\d/.test(debounced),
        }]);
        setSearchError('');
      })
      .finally(() => {
        if (requestId.current === currentRequest) setLoading(false);
      });
    return () => {
      requestId.current += 1;
    };
  }, [canSearch, cityId, cityName, departmentName, disabled, districtId, districtName, provinceName, ubigeoCode, debounced, onSuggestions]);

  useEffect(() => {
    setResolving(false);
    return () => { selectionRequest.current += 1; };
  }, [disabled, canSearch, cityId, districtId, departmentName, provinceName, districtName]);

  const choose = async (suggestion: AddressSuggestion) => {
    const request = ++selectionRequest.current;
    setResolving(false);
    if (suggestion.latitude !== null && suggestion.longitude !== null) {
      onChange(suggestion.line1);
      onSelect(suggestion);
      return;
    }

    // Una sugerencia contextual no tiene coordenadas porque el proveedor no
    // pudo precisar la entrada. Conservamos la calle y dejamos que el cliente
    // confirme el punto exacto en el mapa, sin bloquear el flujo intentando
    // resolverla otra vez en un servicio externo.
    if (suggestion.source === 'context' || suggestion.precision === 'manual') {
      onChange(suggestion.line1);
      onSelect(suggestion);
      return;
    }

    setResolving(true);
    try {
      const resolved = await geoApi.resolveAddress({
        query: suggestion.line1,
        cityId: cityId ?? undefined,
        districtId: districtId ?? undefined,
        department: departmentName,
        province: provinceName,
        district: districtName,
      });
      if (request !== selectionRequest.current) return;
      if (!resolved) {
        onSelect(suggestion);
        toast('No encontramos el número exacto; marca la entrada en el mapa.');
        return;
      }
      onChange(resolved.line1);
      onSelect(resolved);
    } catch (requestError) {
      if (request === selectionRequest.current) toast.error(getApiErrorMessage(requestError));
    } finally {
      if (request === selectionRequest.current) setResolving(false);
    }
  };

  const contextOnly = options.length > 0 && options.every((option) => option.source === 'context');
  const helperText = error
    ?? (!canSearch
      ? 'Selecciona primero el distrito para activar las sugerencias.'
      : searchError
        ? 'No pudimos cargar coincidencias. Puedes escribir la dirección y marcarla en el mapa.'
        : loading || resolving
          ? districtName ? `Buscando dentro de ${districtName}…` : 'Buscando direcciones…'
          : value.trim().length === 1
            ? 'Escribe un carácter más para comenzar la búsqueda.'
      : contextOnly
        ? 'Puedes continuar y ubicar la entrada exacta en el mapa.'
        : options.length > 0
              ? `${options.length} coincidencia${options.length === 1 ? '' : 's'}${districtName ? ` en ${districtName}` : ''}.`
              : districtName
                ? `Las sugerencias se limitarán a ${districtName}.`
                : searchHint);

  return (
    <Autocomplete<AddressSuggestion, false, false, true>
      size={size}
      freeSolo
      autoHighlight
      openOnFocus
      selectOnFocus
      clearOnBlur={false}
      disabled={disabled || !canSearch}
      options={options}
      loading={loading || resolving}
      inputValue={value}
      filterOptions={(rows) => rows}
      getOptionLabel={(option) => (typeof option === 'string' ? option : option.line1)}
      isOptionEqualToValue={(option, selected) =>
        typeof selected !== 'string' && option.id === selected.id
      }
      onInputChange={(_event, nextValue, reason) => {
        if (reason === 'input' || reason === 'clear') {
          selectionRequest.current += 1;
          setResolving(false);
          onChange(nextValue);
        }
      }}
      onChange={(_event, nextValue) => {
        if (nextValue && typeof nextValue !== 'string') void choose(nextValue);
        if (typeof nextValue === 'string' && nextValue.trim().length >= 3) {
          void choose({
            id: `manual-${nextValue}`,
            label: [nextValue, districtName, cityName, 'Perú'].filter(Boolean).join(', '),
            line1: nextValue.trim(),
            district: districtName ?? null,
            districtId: districtId ?? null,
            ubigeoCode: ubigeoCode ?? null,
            city: provinceName ?? cityName ?? null,
            province: provinceName ?? cityName ?? null,
            region: departmentName ?? null,
            postcode: null,
            latitude: null,
            longitude: null,
            source: 'context',
            precision: 'manual',
            hasHouseNumber: /\d/.test(nextValue),
          });
        }
      }}
      noOptionsText={
        value.trim().length < 2
          ? 'Escribe al menos 2 caracteres'
          : 'No hay coincidencias todavía; continúa escribiendo'
      }
      loadingText="Buscando calles y numeraciones…"
      renderOption={(props, option) => (
        <li {...props} key={option.id}>
          <span className="mr-3 grid size-10 shrink-0 place-items-center rounded-card bg-brand-50 text-brand-700 ring-1 ring-brand-100">
            {option.hasHouseNumber && option.source !== 'context' ? (
              <Building2 className="size-4" />
            ) : (
              <MapPin className="size-4" />
            )}
          </span>
          <span className="min-w-0 flex-1 py-0.5">
            <span className="block truncate text-sm font-extrabold text-ink">
              {option.source === 'context' ? `Usar "${option.line1}"` : option.line1}
            </span>
            <span className="mt-0.5 block truncate text-xs text-ink-muted">
              {[option.district, option.city, option.region]
                .filter((item): item is string => Boolean(item))
                .filter((item, index, all) => all.indexOf(item) === index)
                .join(' · ')}
            </span>
          </span>
          <Chip
            size="small"
            label={precisionLabel(option)}
            color={option.precision === 'exact' ? 'success' : 'default'}
            variant={option.precision === 'exact' ? 'filled' : 'outlined'}
            sx={{ ml: 1, display: { xs: 'none', sm: 'inline-flex' }, fontSize: 'var(--type-label-xs)' }}
          />
          {option.latitude !== null ? (
            <Navigation className="ml-2 size-4 shrink-0 text-brand-600" />
          ) : (
            <Search className="ml-2 size-4 shrink-0 text-ink-muted" />
          )}
        </li>
      )}
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
          placeholder={canSearch ? placeholder : 'Elige un distrito para comenzar'}
          error={Boolean(error)}
          helperText={helperText}
          sx={stackedFieldAppearance}
          slotProps={{
            ...params.slotProps,
            htmlInput: { ...params.slotProps.htmlInput, maxLength },
            formHelperText: {
              sx: { minHeight: 20, mt: 1, lineHeight: 1.45 },
            },
            input: {
              ...params.slotProps.input,
              endAdornment: (
                <>
                  {(loading || resolving) && <CircularProgress color="inherit" size={18} />}
                  {params.slotProps.input.endAdornment}
                </>
              ),
            },
          }}
        />
      )}
      slotProps={{
        paper: {
          sx: {
            mt: 1,
            overflow: 'hidden',
            borderRadius: 'var(--radius-card)',
            border: '1px solid',
            borderColor: 'divider',
            boxShadow: 'var(--shadow-e4)',
            '& .MuiAutocomplete-listbox': { p: 1 },
            '& .MuiAutocomplete-option': {
              minHeight: 64,
              borderRadius: 'var(--radius-field)',
              px: 1.25,
              py: 1,
              '@media (max-width: 767px)': {
                minHeight: 52,
                px: 1,
                py: .75,
              },
              '&[aria-selected="true"]': { bgcolor: 'primary.50' },
            },
          },
        },
      }}
    />
  );
};
