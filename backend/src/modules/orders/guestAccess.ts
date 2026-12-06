import crypto from 'node:crypto';
import type { Request } from 'express';
import type { Order } from '@database/models';
import { ApiError } from '@shared/errors/ApiError';

const TOKEN_BYTES = 32;
const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface GuestAccessCredentials {
  token: string;
  hash: string;
  expiresAt: Date;
}

export const createGuestAccessCredentials = (): GuestAccessCredentials => {
  const token = crypto.randomBytes(TOKEN_BYTES).toString('base64url');
  return {
    token,
    hash: crypto.createHash('sha256').update(token).digest('hex'),
    expiresAt: new Date(Date.now() + TOKEN_TTL_MS),
  };
};

export const hashGuestAccessToken = (token: string): string =>
  crypto.createHash('sha256').update(token).digest('hex');

export const guestTokenFromRequest = (req: Request): string | undefined => {
  const header = req.headers['x-guest-order-token'];
  if (typeof header === 'string' && header.trim()) return header.trim();
  const queryToken = req.query.token;
  return typeof queryToken === 'string' && queryToken.trim() ? queryToken.trim() : undefined;
};

export const assertGuestOrderAccess = (order: Pick<Order, 'guestAccessTokenHash' | 'guestAccessTokenExpiresAt'>, token?: string): void => {
  if (!token || !order.guestAccessTokenHash || !order.guestAccessTokenExpiresAt) {
    throw ApiError.forbidden('Necesitas el enlace seguro de este pedido');
  }
  if (order.guestAccessTokenExpiresAt.getTime() <= Date.now()) {
    throw ApiError.forbidden('El enlace seguro de este pedido venció');
  }
  const actual = Buffer.from(hashGuestAccessToken(token), 'utf8');
  const expected = Buffer.from(order.guestAccessTokenHash, 'utf8');
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) {
    throw ApiError.forbidden('El enlace seguro de este pedido no es válido');
  }
};

export type GuestOrderAccess = { userId?: number | null; guestToken?: string };

export const assertOrderAccess = (
  order: Pick<Order, 'userId' | 'guestAccessTokenHash' | 'guestAccessTokenExpiresAt'>,
  access: GuestOrderAccess,
): void => {
  if (order.userId !== null && order.userId !== undefined) {
    if (order.userId !== access.userId) throw ApiError.forbidden('Este pedido no es tuyo');
    return;
  }
  assertGuestOrderAccess(order, access.guestToken);
};
