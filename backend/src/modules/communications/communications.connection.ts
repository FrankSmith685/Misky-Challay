import { z } from 'zod';
import { ApiError } from '@shared/errors/ApiError';
import { messagingConfigService } from './communications.config';

export const metaConnectionInputSchema = z.object({
  phoneNumberId: z.string().trim().max(60).optional(),
  graphVersion: z.string().trim().max(20).optional(),
  supportPhone: z.string().trim().regex(/^(9\d{8})?$/).optional(),
  accessToken: z.string().trim().max(4000).optional(),
});
export type MetaConnectionInput = z.infer<typeof metaConnectionInputSchema>;

/** Checks draft or saved credentials without changing settings or sending messages. */
export const metaConnectionService = {
  async check(input: MetaConnectionInput = {}) {
    const saved = await messagingConfigService.runtime();
    const phoneNumberId = input.phoneNumberId ?? saved.config.phoneNumberId;
    const graphVersion = input.graphVersion ?? saved.config.graphVersion;
    const accessToken = input.accessToken?.trim() || saved.accessToken;
    const supportPhone = input.supportPhone ?? saved.config.supportPhone;
    if (!/^\d+$/.test(phoneNumberId))
      throw ApiError.badRequest('Completa el identificador del número de Meta usando solo dígitos.');
    if (!/^v\d+\.\d+$/.test(graphVersion))
      throw ApiError.badRequest('Completa la versión Graph con el formato v27.0.');
    if (!accessToken)
      throw ApiError.unprocessable('Agrega un access token o conserva el que ya está guardado.');

    let response: Response;
    try {
      response = await fetch(
        `https://graph.facebook.com/${graphVersion}/${phoneNumberId}?fields=display_phone_number,verified_name`,
        { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(10000) },
      );
    } catch {
      throw new ApiError(502, 'Meta no respondió a tiempo o no está disponible. Conservamos tus datos; vuelve a verificar.', 'META_UNAVAILABLE');
    }
    const result = (await response.json().catch(() => ({}))) as {
      display_phone_number?: string;
      verified_name?: string;
      error?: { code?: number; error_subcode?: number };
    };
    if (!response.ok || !result.display_phone_number) {
      const code = result.error?.code;
      if (code === 190)
        throw ApiError.badRequest(
          result.error?.error_subcode === 463
            ? 'El access token venció. Genera uno nuevo en Meta y reemplázalo en esta conexión.'
            : 'Meta rechazó el access token. Copia uno vigente y completo de esta aplicación.',
        );
      if (code === 10 || (code !== undefined && code >= 200 && code <= 299))
        throw ApiError.badRequest('El token no tiene acceso a este número. Revisa sus permisos y los activos asignados en Meta.');
      if (code === 100)
        throw ApiError.badRequest('Meta no encontró un número accesible con ese identificador. Comprueba el Phone Number ID y su relación con el token.');
      throw ApiError.badRequest(`No se pudo comprobar la conexión con Meta (HTTP ${response.status}, código ${code ?? 'sin código'}). Inténtalo nuevamente.`);
    }
    return {
      displayPhone: result.display_phone_number,
      verifiedName: result.verified_name ?? '',
      matchesSupportPhone: supportPhone
        ? result.display_phone_number.replace(/\D/g, '') === `51${supportPhone}`
        : null,
    };
  },
};
