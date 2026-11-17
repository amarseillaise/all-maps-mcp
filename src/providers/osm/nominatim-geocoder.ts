import { boundsAround } from '../../domain/geo.ts';
import type { Location, LocationKind, Geocoder } from '../../domain/geocoding.ts';
import type { Http } from '../../platform/http.ts';
import { nominatimReverseSchema, nominatimSearchSchema, type NominatimObject } from './nominatim-common.ts';

export function nominatimGeocoder(baseUrl: string, http: Http): Geocoder {
  return {
    kinds: ['house', 'street', 'district', 'locality'],
    async geocode(query) {
      const url = endpoint(baseUrl, '/search');
      addCommon(url);
      url.searchParams.set('q', query.query);
      url.searchParams.set('limit', String(query.limit));
      if (query.area) {
        const { sw, ne } = boundsAround(query.area.center, query.area.radiusM);
        url.searchParams.set('viewbox', `${sw.lon},${ne.lat},${ne.lon},${sw.lat}`);
        if (query.area.strict) url.searchParams.set('bounded', '1');
      }
      return (await http.json(url, { schema: nominatimSearchSchema })).map(toLocation);
    },
    async reverse(query) {
      const url = endpoint(baseUrl, '/reverse');
      url.searchParams.set('lat', String(query.point.lat));
      url.searchParams.set('lon', String(query.point.lon));
      url.searchParams.set('zoom', String(zoomFor(query.kind)));
      addCommon(url);
      const result = await http.json(url, { schema: nominatimReverseSchema });
      return 'error' in result ? [] : [toLocation(result)];
    },
  };
}

function endpoint(base: string, path: string) { return new URL(`${base}${path}`); }
function addCommon(url: URL) {
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('addressdetails', '1');
  url.searchParams.set('accept-language', 'ru');
}
function zoomFor(kind?: LocationKind): number {
  return kind === 'street' ? 17 : kind === 'district' ? 14 : kind === 'locality' ? 10 : 18;
}
function toLocation(value: NominatimObject): Location {
  const address = value.address;
  const description = address?.city || address?.town || address?.village || address?.municipality || address?.region || address?.state || null;
  const [minLat, maxLat, minLon, maxLon] = value.boundingbox?.map(Number) ?? [];
  return {
    name: value.name?.trim() || value.display_name.split(',')[0]?.trim() || value.display_name,
    description,
    address: value.display_name,
    kind: value.addresstype ?? null,
    precision: null,
    point: { lat: Number(value.lat), lon: Number(value.lon) },
    bounds: minLat === undefined || maxLat === undefined || minLon === undefined || maxLon === undefined
      ? null
      : { sw: { lat: minLat, lon: minLon }, ne: { lat: maxLat, lon: maxLon } },
    mapsUrl: null,
  };
}
