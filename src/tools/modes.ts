import * as z from 'zod/v4';
import type { TravelMode } from '../domain/routing.ts';
import type { ModuleInfo } from '../modules.ts';

/**
 * Схема mode для route и distance_matrix: только режимы выбранного модуля
 * (DESIGN.md, раздел 3, правило 5), по умолчанию car.
 */
export function travelModeSchema(module: ModuleInfo, modes: readonly TravelMode[]) {
  if (!modes.includes('car')) throw new Error(`Модуль ${module.id} не объявил обязательный режим car`);
  return z
    .enum(modes as [TravelMode, ...TravelMode[]])
    .default('car')
    .describe(`Способ передвижения: ${modes.join(', ')}`);
}
