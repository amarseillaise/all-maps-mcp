import type { Geocoder } from './domain/geocoding.ts';
import type { Links } from './domain/links.ts';
import type { PlaceSearch } from './domain/places.ts';
import type { Router } from './domain/routing.ts';
import type { StaticMap } from './domain/static-map.ts';
import type { Suggester } from './domain/suggest.ts';
import type { Http, HttpOptions } from './platform/http.ts';
import type { Quota } from './platform/quota.ts';

/** Everything modules provide to tools. Each capability is served by exactly one module. */
export type Capabilities = {
  geocoder: Geocoder;
  places: PlaceSearch;
  router: Router;
  links: Links;
  suggest: Suggester;
  staticMap: StaticMap;
};
export type CapabilityId = keyof Capabilities;

/** What a module receives at startup. */
export type ModuleContext = {
  /** Setting value from the environment; an empty string counts as missing. */
  setting(name: string): string | undefined;
  /** HTTP client tagged with the module name. */
  http(options?: Pick<HttpOptions, 'timeoutMs' | 'minIntervalMs'>): Http;
  /**
   * Daily request budget of the module, shared by all server instances (kept in a file).
   * Needed for services that block the key for exceeding the limit.
   */
  quota(dailyBudget: number): Quota;
  /** Always-on operational log, used for exceptional provider workarounds. */
  log(line: string): void;
};

/** The module failed to start and says why: "YANDEX_GEOCODER_API_KEY is not set". */
export type Disabled = { disabled: string };

export type ModuleInfo = {
  id: string;
  /** Attribution of the data source in tool responses. */
  attribution: string;
};

/** A module is one external service. */
export type MapsModule = ModuleInfo & {
  /** Declared up front: the report knows what is lost even if the module fails to start. */
  provides: readonly CapabilityId[];
  init(context: ModuleContext): Partial<Capabilities> | Disabled;
};

/** A capability together with the module that serves it. */
export type Bound<T> = { module: ModuleInfo; port: T };
export type BoundCapabilities = { [C in CapabilityId]?: Bound<Capabilities[C]> };

/** Declares a module. TypeScript checks that init returns everything promised in provides. */
export function defineModule<P extends CapabilityId>(module: ModuleInfo & {
  provides: readonly P[];
  init(context: ModuleContext): Pick<Capabilities, P> | Disabled;
}): MapsModule {
  return module;
}

/** Name of the setting that picks the module for a capability: geocoder → MAPS_MCP_GEOCODER. */
export const settingFor = (capability: CapabilityId) => `MAPS_MCP_${capability.toUpperCase()}`;
