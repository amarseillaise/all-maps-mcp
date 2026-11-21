import * as z from 'zod/v4';
import { MapsError } from '../domain/errors.ts';
import type { SearchArea } from '../domain/geocoding.ts';
import type { Point } from '../domain/geo.ts';
import { pointSchema } from './tool.ts';

/** Область по умолчанию, если задан только центр: примерно город с пригородами. */
export const DEFAULT_RADIUS_M = 50_000;

export const areaInputShape = {
  near: pointSchema.optional().describe('Центр области поиска, например { lat: 55.75, lon: 37.62 }'),
  radius_m: z.number().int().min(100).max(200_000).optional().describe(`Радиус области в метрах; по умолчанию ${DEFAULT_RADIUS_M}, если задан near`),
  strict: z.boolean().optional().describe('true — искать только внутри области; по умолчанию false'),
};

/** Общая для геокодера и подсказок проверка области поиска. */
export function searchArea(near: Point | undefined, radiusM: number | undefined, strict: boolean | undefined): SearchArea | undefined {
  if (!near && (radiusM !== undefined || strict !== undefined)) {
    throw new MapsError('invalid_input', 'radius_m и strict требуют параметр near.', { hint: 'Добавьте near с центром области поиска.' });
  }
  return near && { center: near, radiusM: radiusM ?? DEFAULT_RADIUS_M, strict: strict ?? false };
}
