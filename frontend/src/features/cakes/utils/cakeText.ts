const FILLER_ONLY = /^(?:[.\u2026…\-_–—\s]+|n\.?\/?a\.?|sin especificar|sin definir|por definir)$/i;
const TRAILING_PUNCTUATION = /[.\u2026…]{3,}\s*$/u;

/** Limpia textos opcionales sin alterar palabras ni puntuaciÃ³n interna. */
export const cleanCakeText = (value: string | null | undefined, preserveNewlines = false) => {
  if (!value) return '';
  const normalized = value.replace(/\r\n?/g, '\n').trim();
  if (!normalized || FILLER_ONLY.test(normalized)) return '';
  const withoutTrailingPunctuation = normalized.replace(TRAILING_PUNCTUATION, '').trim();
  if (!withoutTrailingPunctuation || FILLER_ONLY.test(withoutTrailingPunctuation)) return '';
  return preserveNewlines
    ? withoutTrailingPunctuation
    : withoutTrailingPunctuation.replace(/\s+/g, ' ');
};

export const cleanCakeDetails = (details?: { inscription?: string | null; occasion?: string | null; finish?: string | null }) => ({
  inscription: cleanCakeText(details?.inscription),
  occasion: cleanCakeText(details?.occasion),
  finish: cleanCakeText(details?.finish),
});
