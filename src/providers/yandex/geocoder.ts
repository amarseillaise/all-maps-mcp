import * as z from 'zod/v4';
import { boundsAround, type Point } from '../../domain/geo.ts';
import type { Geocoder, Location } from '../../domain/geocoding.ts';
import { defineModule } from '../../modules.ts';
import type { Http } from '../../platform/http.ts';
import type { Quota } from '../../platform/quota.ts';
import { budgetFrom, YANDEX_ATTRIBUTION, yandexError } from './common.ts';
import { yandexLinks } from './links.ts';

const BASE_URL = 'https://geocode-maps.yandex.ru/v1/';

/** Coordinates in the response are a "longitude latitude" string (checked against the live service on 2026-11-21: Tverskaya, 7 → "37.611212 55.757972"). */
const posSchema = z.string().regex(/^-?\d+(\.\d+)? -?\d+(\.\d+)?$/, 'ожидались координаты «долгота широта»');

function parsePos(pos: string): Point {
  const [lon, lat] = pos.split(' ').map(Number) as [number, number]; // format checked by posSchema
  return { lat, lon };
}

const geoObjectSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  metaDataProperty: z.object({
    GeocoderMetaData: z.object({
      kind: z.string(),
      precision: z.string(),
      text: z.string(),
      Address: z.object({ formatted: z.string().optional() }).optional(),
    }),
  }),
  boundedBy: z.object({ Envelope: z.object({ lowerCorner: posSchema, upperCorner: posSchema }) }).optional(),
  Point: z.object({ pos: posSchema }),
});
const responseSchema = z.object({
  response: z.object({ GeoObjectCollection: z.object({ featureMember: z.array(z.object({ GeoObject: geoObjectSchema })) }) }),
});

function toLocation(geo: z.infer<typeof geoObjectSchema>): Location {
  const meta = geo.metaDataProperty.GeocoderMetaData;
  const point = parsePos(geo.Point.pos);
  const envelope = geo.boundedBy?.Envelope;
  return {
    name: geo.name,
    description: geo.description ?? null,
    address: meta.Address?.formatted ?? meta.text,
    kind: meta.kind,
    precision: meta.precision,
    point,
    bounds: envelope ? { sw: parsePos(envelope.lowerCorner), ne: parsePos(envelope.upperCorner) } : null,
    // Yandex's terms require showing the user an "Open in Maps" link.
    mapsUrl: yandexLinks.point({ point, zoom: 17, traffic: false }),
  };
}

export function createYandexGeocoder({ key, http, quota }: { key: string; http: Http; quota: Quota }): Geocoder {
  async function request(params: Record<string, string>): Promise<Location[]> {
    const url = new URL(BASE_URL);
    for (const [name, value] of Object.entries({ apikey: key, format: 'json', lang: 'ru_RU', ...params })) url.searchParams.set(name, value);
    quota.take();
    const data = await http.json(url, { schema: responseSchema, onError: yandexError });
    return data.response.GeoObjectCollection.featureMember.map((member) => toLocation(member.GeoObject)); // keep Yandex's order
  }

  return {
    kinds: ['house', 'street', 'metro', 'district', 'locality'],

    geocode: ({ query, area, limit }) => {
      const params: Record<string, string> = { geocode: query, results: String(limit) };
      if (area) {
        const { sw, ne } = boundsAround(area.center, area.radiusM);
        params.bbox = `${sw.lon},${sw.lat}~${ne.lon},${ne.lat}`; // Yandex: longitude, latitude
        if (area.strict) params.rspn = '1'; // without rspn, the area only boosts nearby results
      }
      return request(params);
    },

    reverse: ({ point, kind, limit }) =>
      request({ geocode: `${point.lon},${point.lat}`, results: String(limit), ...(kind && { kind }) }), // sco=longlat by default

    // A suggested organization often has no house in its address (a fuel station on a highway is
    // "…, Tolsko-Maydansky village council"): its address finds only the village, its uri finds the station itself.
    lookup: (uri) => request({ uri }),
  };
}

export const yandexGeocoderModule = defineModule({
  id: 'yandex_geocoder',
  attribution: YANDEX_ATTRIBUTION,
  provides: ['geocoder'],
  init: ({ setting, http, quota }) => {
    const key = setting('YANDEX_GEOCODER_API_KEY');
    if (!key) return { disabled: 'не задан YANDEX_GEOCODER_API_KEY' };
    const budget = budgetFrom(setting, 'MAPS_MCP_BUDGET_GEOCODER', 900); // free limit: 1000 per day
    return { geocoder: createYandexGeocoder({ key, http: http(), quota: quota(budget) }) };
  },
});
