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
import { searchPlacesTool } from './tools/search-places.ts';
import { staticMapTool } from './tools/static-map.ts';
import { suggestTool } from './tools/suggest.ts';
import type { ToolDef } from './tools/tool.ts';

/**
 * Единственное место, где перечислены модули и инструменты.
 * Убрать модуль из сервера — удалить его строку здесь; остальное продолжит работать.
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

/** Порядок здесь — порядок инструментов в tools/list: от адреса к маршруту. */
export const TOOLS: readonly ToolDef[] = [
  suggestTool,
  geocodeTool,
  reverseGeocodeTool,
  searchPlacesTool,
  routeTool,
  distanceMatrixTool,
  mapsLinkTool,
  staticMapTool,
];
