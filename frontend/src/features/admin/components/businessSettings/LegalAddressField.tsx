import { lazy, Suspense, useCallback, useRef, useState } from 'react';
import { MapPin } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { Input } from '@components/ui/Input';
import { Modal } from '@components/ui/Modal';
import { Textarea } from '@components/ui/Textarea';
import { AddressAutocomplete } from '@features/geo/components/AddressAutocomplete';
import type { MapPosition } from '@features/geo/components/AddressMapPicker';
import { CoverageMapErrorBoundary } from '@features/geo/components/CoverageMapErrorBoundary';
import type { AddressSuggestion } from '@features/geo/types';
import { SettingsLoading } from './SettingsEditorForm';

const AddressMapPicker = lazy(() =>
  import('@features/geo/components/AddressMapPicker').then((module) => ({
    default: module.AddressMapPicker,
  })),
);
const MAX_ADDRESS_LENGTH = 255;
const MAX_SEARCH_LENGTH = 160;

function formatSuggestion(suggestion: AddressSuggestion) {
  const line = suggestion.line1.trim() || suggestion.label.trim();
  if (suggestion.source === 'context') return line;
  const parts = [
    ...line.split(','),
    suggestion.district,
    suggestion.province ?? suggestion.city,
    suggestion.region,
  ]
    .map((part) => part?.trim() ?? '')
    .filter(Boolean);
  return parts
    .filter(
      (part, index) =>
        parts.findIndex(
          (other) => other.toLocaleLowerCase('es') === part.toLocaleLowerCase('es'),
        ) === index,
    )
    .join(', ');
}

function normalizeAddress(text: string) {
  return text.normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('es')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/ peru$/, '');
}

function findPreview(query: string, suggestions: AddressSuggestion[]): MapPosition | null {
  const search = normalizeAddress(query);
  const matches = new Map<string, MapPosition>();
  for (const suggestion of suggestions) {
    const { latitude, longitude } = suggestion;
    if (suggestion.source === 'context' || latitude === null || longitude === null) continue;
    const matchesText = [formatSuggestion(suggestion), suggestion.label]
      .some((text) => normalizeAddress(text) === search);
    if (matchesText) matches.set(`${latitude.toFixed(5)},${longitude.toFixed(5)}`, { latitude, longitude });
  }
  return matches.size === 1 ? matches.values().next().value ?? null : null;
}

function LegalAddressDialog({
  address,
  onClose,
  onUse,
}: {
  address: string;
  onClose: () => void;
  onUse: (value: string) => void;
}) {
  const [query, setQuery] = useState(address.slice(0, MAX_SEARCH_LENGTH));
  const currentQuery = useRef(query);
  const [review, setReview] = useState(address);
  const [position, setPosition] = useState<MapPosition | null>(null);
  const [preview, setPreview] = useState<MapPosition | null>(null);
  const [suggestion, setSuggestion] = useState<AddressSuggestion | null>(null);
  const [resolving, setResolving] = useState(false);
  const [noMatch, setNoMatch] = useState(false);
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null);
  const editedDuringLookup = useRef(false);
  const reviewedAddress = review.trim();
  const reviewError =
    reviewedAddress.length > MAX_ADDRESS_LENGTH
      ? 'Usa hasta 255 caracteres.'
      : reviewedAddress.length > 0 && reviewedAddress.length < 8
        ? 'Ingresa el domicilio completo.'
        : undefined;

  const chooseAddress = (result: AddressSuggestion) => {
    setSuggestion(result);
    setPosition(
      result.latitude !== null && result.longitude !== null
        ? { latitude: result.latitude, longitude: result.longitude }
        : null,
    );
    setReview(formatSuggestion(result));
    setNoMatch(false);
  };

  const updateQuery = (value: string) => {
    const nextQuery = value.slice(0, MAX_SEARCH_LENGTH);
    if (nextQuery === currentQuery.current) return;
    currentQuery.current = nextQuery;
    setQuery(nextQuery);
    setPreview(null);
    setPosition(null);
    setSuggestion(null);
    setNoMatch(false);
  };

  const previewSuggestions = useCallback((search: string, results: AddressSuggestion[]) => {
    if (search === currentQuery.current.trim()) setPreview(findPreview(search, results));
  }, []);

  const usePinAddress = (result: AddressSuggestion) => {
    setSuggestion(result);
    if (!editedDuringLookup.current) setReview(formatSuggestion(result));
  };

  const reviewHint = noMatch
    ? 'Puedes escribir el domicilio cuando el mapa no encuentre una coincidencia.'
    : suggestion?.precision === 'approximate' || suggestion?.precision === 'near'
      ? 'Revisa la numeración y completa los detalles.'
      : 'Incluye oficina, piso o interior si corresponde.';

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Ubicar domicilio legal"
      description="Busca la dirección o marca un punto en el mapa. Revisa el texto antes de usarlo."
      icon={MapPin}
      maxWidth="md"
      contentLayout="sections"
      density="compact"
      disableBackdropClose
      actions={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={!reviewedAddress || Boolean(reviewError) || resolving}
            onClick={() => onUse(reviewedAddress)}
          >
            Usar esta dirección
          </Button>
        </>
      }
    >
      <div data-ui-field-layout="stacked" className="grid min-w-0 gap-3 sm:gap-4">
        <div className="grid min-w-0 items-start gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-3">
          <AddressAutocomplete
            label="Buscar dirección"
            value={query}
            cityId={null}
            requireDistrict={false}
            maxLength={MAX_SEARCH_LENGTH}
            searchHint="Escribe la calle, el número y el distrito."
            disabled={resolving}
            onChange={updateQuery}
            onSelect={chooseAddress}
            onSuggestions={previewSuggestions}
          />
          <div ref={setToolbar} className="empty:hidden sm:pt-[26px]" />
        </div>
        <div className="min-w-0">
          <CoverageMapErrorBoundary fallbackDescription="Puedes escribir el domicilio en el campo de revisión.">
            <Suspense fallback={<SettingsLoading>Cargando mapa…</SettingsLoading>}>
              <AddressMapPicker
                compactControls
                layout="dialog"
                toolbarContainer={toolbar}
                requireUbigeo={false}
                value={position}
                previewPosition={preview}
                address={suggestion}
                selectionConfirmed={Boolean(position && suggestion)}
                onChange={(next) => {
                  editedDuringLookup.current = false;
                  setPosition(next);
                  setSuggestion(null);
                  setNoMatch(false);
                }}
                onAddressResolved={usePinAddress}
                onAddressResolutionFailed={() => setNoMatch(true)}
                onResolvingChange={setResolving}
              />
            </Suspense>
          </CoverageMapErrorBoundary>
        </div>
        <div className="min-w-0 rounded-card border border-line bg-surface p-3 sm:px-4">
          <Textarea
            label="Dirección para publicar"
            rows={2}
            density="compact"
            maxLength={MAX_ADDRESS_LENGTH}
            value={review}
            error={reviewError}
            hint={reviewHint}
            onChange={(event) => {
              editedDuringLookup.current = true;
              setReview(event.target.value);
            }}
          />
        </div>
      </div>
    </Modal>
  );
}

export function LegalAddressField({
  value,
  error,
  onChange,
}: {
  value: string;
  error?: string;
  onChange: (value: string) => void;
}) {
  const [mapOpen, setMapOpen] = useState(false);

  return (
    <div className="grid min-w-0 gap-1.5">
      <Input
        label="Domicilio legal"
        maxLength={MAX_ADDRESS_LENGTH}
        value={value}
        error={error}
        onChange={(event) => onChange(event.target.value)}
      />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="max-w-full justify-self-start"
        leftIcon={<MapPin className="size-4" />}
        aria-haspopup="dialog"
        onClick={() => setMapOpen(true)}
      >
        Ubicar en mapa
      </Button>
      {mapOpen && (
        <LegalAddressDialog
          address={value}
          onClose={() => setMapOpen(false)}
          onUse={(address) => {
            onChange(address);
            setMapOpen(false);
          }}
        />
      )}
    </div>
  );
}
