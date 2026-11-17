import type { MapsModule } from './modules.ts';
import type { ToolDef } from './tools/tool.ts';

/**
 * Единственное место, где перечислены модули и инструменты.
 * Убрать модуль из сервера — удалить его строку здесь; остальное продолжит работать.
 */
export const MODULES: readonly MapsModule[] = [];

/** Порядок здесь — порядок инструментов в tools/list. */
export const TOOLS: readonly ToolDef[] = [];
