import { boundsAround } from '../../domain/geo.ts';
import type { Geocoder, Location, LocationKind } from '../../domain/geocoding.ts';
import type { Http } from '../../platform/http.ts';
import { type NominatimObject, nominatimReverseSchema, nominatimSearchSchema, nominatimUrl, streetAddress } from './nominatim-common.ts';

/** Масштаб обратного геокодирования Nominatim: чем больше, тем мельче объект. */
const ZOOM: Record<Exclude<LocationKind, 'metro'>, number> = { house: 18, street: 17, district: 14, locality: 10 };

export function nominatimGeocoder(baseUrl: string, http: Http): Geocoder {
  return {
    kinds: ['house', 'street', 'district', 'locality'], // метро Nominatim не умеет

    async geocode({ query, area, limit }) {
      const params: Record<string, string | number> = { q: query, limit };
      if (area) {
        const { sw, ne } = boundsAround(area.center, area.radiusM);
        params.viewbox = `${sw.lon},${ne.lat},${ne.lon},${sw.lat}`; // Nominatim: левая, верхняя, правая, нижняя
        if (area.strict) params.bounded = 1; // без bounded область только поднимает близкие результаты
      }
      const found = await http.json(nominatimUrl(baseUrl, '/search', params), { schema: nominatimSearchSchema });
      return found.map(toLocation);
    },

    async reverse({ point, kind }) {
      const zoom = kind && kind !== 'metro' ? ZOOM[kind] : ZOOM.house;
      const url = nominatimUrl(baseUrl, '/reverse', { lat: point.lat, lon: point.lon, zoom });
      const found = await http.json(url, { schema: nominatimReverseSchema });
      return 'error' in found ? [] : [toLocation(found)]; // reverse всегда отдаёт один объект
    },
  };
}

function toLocation(item: NominatimObject): Location {
  const { address } = item;
  const [minLat, maxLat, minLon, maxLon] = (item.boundingbox ?? []).map(Number);
  return {
    // У домов обычно нет name; «1-я Тверская-Ямская улица, 7» понятнее, чем «7».
    name: item.name?.trim() || streetAddress(address) || item.display_name.split(',')[0]?.trim() || item.display_name,
    description: address?.city || address?.town || address?.village || address?.state || null,
    address: item.display_name,
    kind: item.addresstype ?? null,
    precision: null,
    point: { lat: Number(item.lat), lon: Number(item.lon) },
    bounds:
      minLat === undefined || maxLat === undefined || minLon === undefined || maxLon === undefined
        ? null
        : { sw: { lat: minLat, lon: minLon }, ne: { lat: maxLat, lon: maxLon } },
    mapsUrl: null,
  };
}
