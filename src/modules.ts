import type { Geocoder } from './domain/geocoding.ts';
import type { Links } from './domain/links.ts';
import type { PlaceSearch } from './domain/places.ts';
import type { Router } from './domain/routing.ts';
import type { Http, HttpOptions } from './platform/http.ts';

/** Всё, что модули дают инструментам. Каждую возможность обслуживает ровно один модуль. */
export type Capabilities = {
  geocoder: Geocoder;
  places: PlaceSearch;
  router: Router;
  links: Links;
};
export type CapabilityId = keyof Capabilities;

/** Что модуль получает при запуске. */
export type ModuleContext = {
  /** Значение настройки из окружения; пустая строка считается отсутствием. */
  setting(name: string): string | undefined;
  /** HTTP-клиент, подписанный именем модуля. */
  http(options?: Pick<HttpOptions, 'timeoutMs' | 'minIntervalMs'>): Http;
};

/** Модуль не поднялся и объясняет почему: «не задан YANDEX_GEOCODER_API_KEY». */
export type Disabled = { disabled: string };

export type ModuleInfo = {
  id: string;
  /** Подпись источника данных в ответах инструментов. */
  attribution: string;
};

/** Модуль — один внешний сервис. */
export type MapsModule = ModuleInfo & {
  /** Объявлено заранее: отчёт знает, что теряется, даже если модуль не поднялся. */
  provides: readonly CapabilityId[];
  init(context: ModuleContext): Partial<Capabilities> | Disabled;
};

/** Возможность вместе с модулем, который её обслуживает. */
export type Bound<T> = { module: ModuleInfo; port: T };
export type BoundCapabilities = { [C in CapabilityId]?: Bound<Capabilities[C]> };

/** Объявляет модуль. TypeScript проверяет, что init отдаёт всё, что обещано в provides. */
export function defineModule<P extends CapabilityId>(module: ModuleInfo & {
  provides: readonly P[];
  init(context: ModuleContext): Pick<Capabilities, P> | Disabled;
}): MapsModule {
  return module;
}

/** Имя настройки, которой выбирается модуль для возможности: geocoder → MAPS_MCP_GEOCODER. */
export const settingFor = (capability: CapabilityId) => `MAPS_MCP_${capability.toUpperCase()}`;
