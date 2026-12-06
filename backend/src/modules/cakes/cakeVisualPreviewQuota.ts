import { QueryTypes } from 'sequelize';
import { sequelize } from '@database/connection';
import { ApiError } from '@shared/errors/ApiError';
import { dayInLima } from './cakeProduction.service';

const dailyLimit = 3;
const dayMs = 24 * 60 * 60 * 1000;

export const cakeVisualPreviewQuota = (used: number, now: Date) => {
  const midnight = new Date(`${dayInLima(now)}T00:00:00-05:00`);
  return {
    dailyLimit,
    remaining: Math.max(0, dailyLimit - used),
    resetsAt: new Date(midnight.getTime() + dayMs).toISOString(),
  };
};

type Usage = { day: string; used: number };
const readUsage = 'SELECT CAST(usage_day AS CHAR) AS day, used FROM cake_visual_preview_usage WHERE user_id = :userId';

export const getCakeVisualPreviewQuota = async (userId: number) => {
  const [usage] = await sequelize.query<Usage>(readUsage, {
    type: QueryTypes.SELECT,
    replacements: { userId },
  });
  const now = new Date();
  return cakeVisualPreviewQuota(usage?.day === dayInLima(now) ? usage.used : 0, now);
};

export const consumeCakeVisualPreviewAttempt = (userId: number) =>
  sequelize.transaction(async (transaction) => {
    const replacements = { userId, day: dayInLima(new Date()) };
    // An account row serializes attempts across requests and server instances.
    await sequelize.query(`
      INSERT INTO cake_visual_preview_usage (user_id, usage_day, used)
      VALUES (:userId, :day, 0)
      ON DUPLICATE KEY UPDATE user_id = user_id
    `, { replacements, transaction });
    const [usage] = await sequelize.query<Usage>(`${readUsage} FOR UPDATE`, {
      type: QueryTypes.SELECT,
      replacements: { userId },
      transaction,
    });
    const now = new Date();
    const day = dayInLima(now);
    const used = usage.day === day ? usage.used : 0;
    const quota = cakeVisualPreviewQuota(used, now);
    if (!quota.remaining) {
      throw new ApiError(429, 'Usaste tus 3 intentos de IA de hoy. Se renuevan a medianoche, hora de Lima.', 'CAKE_PREVIEW_DAILY_LIMIT');
    }
    await sequelize.query('UPDATE cake_visual_preview_usage SET usage_day = :day, used = :used WHERE user_id = :userId', {
      replacements: { userId, day, used: used + 1 },
      transaction,
    });
    return cakeVisualPreviewQuota(used + 1, now);
  });
