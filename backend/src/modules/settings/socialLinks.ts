/** Redes sociales publicables desde la configuracion del negocio. */
export const SOCIAL_PLATFORMS = ['instagram', 'facebook', 'tiktok', 'youtube'] as const;

export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

export interface BusinessSocialLink {
  platform: SocialPlatform;
  url: string;
  enabled: boolean;
}

export const defaultSocialLinks = (): BusinessSocialLink[] =>
  SOCIAL_PLATFORMS.map((platform) => ({ platform, url: '', enabled: false }));

const isPlatform = (value: unknown): value is SocialPlatform =>
  typeof value === 'string' && (SOCIAL_PLATFORMS as readonly string[]).includes(value);

export const isHttpUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
};

/** Devuelve siempre las cuatro plataformas en un orden estable para el panel. */
export const normalizeSocialLinks = (value: unknown): BusinessSocialLink[] => {
  const entries = Array.isArray(value) ? value : [];
  const byPlatform = new Map<SocialPlatform, BusinessSocialLink>();

  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const candidate = entry as Record<string, unknown>;
    if (!isPlatform(candidate.platform) || byPlatform.has(candidate.platform)) continue;
    const url = typeof candidate.url === 'string' ? candidate.url.trim() : '';
    byPlatform.set(candidate.platform, {
      platform: candidate.platform,
      url,
      enabled: candidate.enabled === true && Boolean(url) && isHttpUrl(url),
    });
  }

  return SOCIAL_PLATFORMS.map((platform) => byPlatform.get(platform) ?? ({
    platform,
    url: '',
    enabled: false,
  }));
};

/** Solo los enlaces publicables llegan a la respuesta publica. */
export const publicSocialLinks = (value: unknown): BusinessSocialLink[] =>
  normalizeSocialLinks(value).filter((link) => link.enabled && isHttpUrl(link.url));
