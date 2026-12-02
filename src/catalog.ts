import type { MapsModule } from './modules.ts';
import { nominatimModule } from './providers/osm/nominatim.ts';
import { osrmModule } from './providers/osm/osrm.ts';
import { valhallaModule } from './providers/osm/valhalla.ts';
import { yandexGeocoderModule } from './providers/yandex/geocoder.ts';
import { yandexLinksModule } from './providers/yandex/links.ts';
import { yandexStaticMapModule } from './providers/yandex/static-map.ts';
import { yandexSuggestModule } from './providers/yandex/suggest.ts';
import { distanceMatrixTool } from './tools/distance-matrix.ts';
import { geocodeTool } from './tools/geocode.ts';
import { mapsLinkTool } from './tools/maps-link.ts';
import { reverseGeocodeTool } from './tools/reverse-geocode.ts';
import { routeTool } from './tools/route.ts';
import { routeLinksTool } from './tools/route-links.ts';
import { routeOptimizeTool } from './tools/route-optimize.ts';
import { searchPlacesTool } from './tools/search-places.ts';
import { staticMapTool } from './tools/static-map.ts';
import { suggestTool } from './tools/suggest.ts';
import type { ToolDef } from './tools/tool.ts';

/**
 * The only place where modules and tools are listed.
 * To drop a module from the server, delete its line here; the rest keeps working.
 */
export const MODULES: readonly MapsModule[] = [
  yandexGeocoderModule,
  yandexSuggestModule,
  yandexStaticMapModule,
  yandexLinksModule,
  nominatimModule,
  valhallaModule,
  osrmModule,
];

/** The order here is the order of tools in tools/list: from address to route. */
export const TOOLS: readonly ToolDef[] = [
  suggestTool,
  geocodeTool,
  reverseGeocodeTool,
  searchPlacesTool,
  routeTool,
  distanceMatrixTool,
  routeOptimizeTool,
  mapsLinkTool,
  routeLinksTool,
  staticMapTool,
];
