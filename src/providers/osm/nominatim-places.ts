import { boundsAround, distanceMeters } from '../../domain/geo.ts';
import type { PlaceCategory, PlaceSearch, Place } from '../../domain/places.ts';
import type { Http } from '../../platform/http.ts';
import { nominatimSearchSchema, type NominatimObject } from './nominatim-common.ts';

type CategoryDefinition = { phrase: string; tags: string[] };
const CATEGORIES: Record<PlaceCategory, CategoryDefinition> = {
  pharmacy: { phrase: 'pharmacy', tags: ['amenity=pharmacy'] }, hospital: { phrase: 'hospital', tags: ['amenity=hospital'] },
  clinic: { phrase: 'clinic', tags: ['amenity=clinic'] }, dentist: { phrase: 'dentist', tags: ['amenity=dentist'] },
  cafe: { phrase: 'cafe', tags: ['amenity=cafe'] }, restaurant: { phrase: 'restaurant', tags: ['amenity=restaurant'] },
  fast_food: { phrase: 'fast food', tags: ['amenity=fast_food'] }, bar: { phrase: 'bar', tags: ['amenity=bar', 'amenity=pub'] },
  supermarket: { phrase: 'supermarket', tags: ['shop=supermarket'] }, convenience: { phrase: 'convenience store', tags: ['shop=convenience'] },
  bakery: { phrase: 'bakery', tags: ['shop=bakery'] }, mall: { phrase: 'mall', tags: ['shop=mall'] },
  atm: { phrase: 'atm', tags: ['amenity=atm'] }, bank: { phrase: 'bank', tags: ['amenity=bank'] }, post_office: { phrase: 'post office', tags: ['amenity=post_office'] },
  fuel: { phrase: 'fuel', tags: ['amenity=fuel'] }, charging_station: { phrase: 'charging station', tags: ['amenity=charging_station'] },
  parking: { phrase: 'parking', tags: ['amenity=parking'] }, car_wash: { phrase: 'car wash', tags: ['amenity=car_wash'] }, car_repair: { phrase: 'car repair', tags: ['shop=car_repair'] },
  hotel: { phrase: 'hotel', tags: ['tourism=hotel'] }, hostel: { phrase: 'hostel', tags: ['tourism=hostel'] },
  school: { phrase: 'school', tags: ['amenity=school'] }, kindergarten: { phrase: 'kindergarten', tags: ['amenity=kindergarten'] },
  museum: { phrase: 'museum', tags: ['tourism=museum'] }, cinema: { phrase: 'cinema', tags: ['amenity=cinema'] }, theatre: { phrase: 'theatre', tags: ['amenity=theatre'] },
  park: { phrase: 'park', tags: ['leisure=park'] }, sports_centre: { phrase: 'sports centre', tags: ['leisure=sports_centre'] },
  hairdresser: { phrase: 'hairdresser', tags: ['shop=hairdresser'] }, toilets: { phrase: 'toilets', tags: ['amenity=toilets'] },
  station: { phrase: 'station', tags: ['railway=station'] }, bus_stop: { phrase: 'bus stop', tags: ['highway=bus_stop'] },
};

export function nominatimPlaces(baseUrl: string, http: Http): PlaceSearch {
  return {
    async search(query) {
      const { sw, ne } = boundsAround(query.near, query.radiusM);
      const url = new URL(`${baseUrl}/search`);
      url.searchParams.set('q', query.category ? CATEGORIES[query.category].phrase : query.name ?? '');
      url.searchParams.set('format', 'jsonv2');
      url.searchParams.set('addressdetails', '1');
      url.searchParams.set('extratags', '1');
      url.searchParams.set('limit', '40');
      url.searchParams.set('bounded', '1');
      url.searchParams.set('viewbox', `${sw.lon},${ne.lat},${ne.lon},${sw.lat}`);
      url.searchParams.set('accept-language', 'ru');
      const found = await http.json(url, { schema: nominatimSearchSchema });
      const needle = query.name?.toLocaleLowerCase('ru');
      const places = found.flatMap((item) => {
        if (query.category && !matches(item, CATEGORIES[query.category])) return [];
        const itemName = item.name?.trim() || null;
        if (query.category && needle && !itemName?.toLocaleLowerCase('ru').includes(needle)) return [];
        const point = { lat: Number(item.lat), lon: Number(item.lon) };
        const distanceM = distanceMeters(query.near, point);
        if (distanceM > query.radiusM) return [];
        const place = toPlace(item, point, distanceM, query.category);
        return place ? [place] : [];
      }).sort((a, b) => a.distanceM - b.distanceM).slice(0, query.limit);
      return { places, truncated: found.length === 40 };
    },
  };
}

function matches(item: NominatimObject, category: CategoryDefinition) {
  const tags = category.tags;
  return tags.some((tag) => {
    const [key, value] = tag.split('=');
    return item.category === key && item.type === value;
  });
}
function toPlace(item: NominatimObject, point: Place['point'], distanceM: number, requested?: PlaceCategory): Place | null {
  const category = requested ?? Object.entries(CATEGORIES).find(([, def]) => matches(item, def))?.[0] as PlaceCategory | undefined;
  // Without a matching known OSM tag, the Place contract has no “unknown” value; omit it.
  if (!category) return null;
  const address = item.address?.road ? [item.address.road, item.address.house_number].filter(Boolean).join(' ') : null;
  const extras = item.extratags;
  return {
    name: item.name?.trim() || null,
    category,
    address,
    point,
    distanceM,
    openingHours: extras?.opening_hours ?? null,
    phone: extras?.phone ?? extras?.['contact:phone'] ?? null,
    website: extras?.website ?? extras?.['contact:website'] ?? null,
  };
}
