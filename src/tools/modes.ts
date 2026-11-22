import * as z from 'zod/v4';
import type { TravelMode } from '../domain/routing.ts';
import type { ModuleInfo } from '../modules.ts';

/**
 * Schema of `mode` for route and distance_matrix: only the modes of the selected module,
 * car by default.
 */
export function travelModeSchema(module: ModuleInfo, modes: readonly TravelMode[]) {
  if (!modes.includes('car')) throw new Error(`Модуль ${module.id} не объявил обязательный режим car`);
  return z
    .enum(modes as [TravelMode, ...TravelMode[]])
    .default('car')
    .describe(`Способ передвижения: ${modes.join(', ')}`);
}
