import { boundsAround, distanceMeters } from '../../domain/geo.ts';
import type { Place, PlaceCategory, PlaceSearch } from '../../domain/places.ts';
import type { Http } from '../../platform/http.ts';
import { type NominatimObject, nominatimSearchSchema, nominatimUrl, streetAddress } from './nominatim-common.ts';

/** Nominatim result limit per request. */
const MAX_RESULTS = 40;

/**
 * How a category is searched for in Nominatim: an English phrase (which it understands as a category) and OSM tags,
 * used to drop unrelated objects; for "atm" it mixes in art centers.
 * Each phrase was checked against the live service.
 */
const CATEGORIES: Record<PlaceCategory, { phrase: string; tags: string[] }> = {
  pharmacy: { phrase: 'pharmacy', tags: ['amenity=pharmacy'] },
  hospital: { phrase: 'hospital', tags: ['amenity=hospital'] },
  clinic: { phrase: 'clinic', tags: ['amenity=clinic'] },
  dentist: { phrase: 'dentist', tags: ['amenity=dentist'] },
  cafe: { phrase: 'cafe', tags: ['amenity=cafe'] },
  restaurant: { phrase: 'restaurant', tags: ['amenity=restaurant'] },
  fast_food: { phrase: 'fast food', tags: ['amenity=fast_food'] },
  bar: { phrase: 'bar', tags: ['amenity=bar', 'amenity=pub'] },
  supermarket: { phrase: 'supermarket', tags: ['shop=supermarket'] },
  convenience: { phrase: 'convenience store', tags: ['shop=convenience'] },
  bakery: { phrase: 'bakery', tags: ['shop=bakery'] },
  mall: { phrase: 'mall', tags: ['shop=mall'] },
  atm: { phrase: 'atm', tags: ['amenity=atm'] },
  bank: { phrase: 'bank', tags: ['amenity=bank'] },
  post_office: { phrase: 'post office', tags: ['amenity=post_office'] },
  fuel: { phrase: 'fuel', tags: ['amenity=fuel'] },
  charging_station: { phrase: 'charging station', tags: ['amenity=charging_station'] },
  parking: { phrase: 'parking', tags: ['amenity=parking'] },
  car_wash: { phrase: 'car wash', tags: ['amenity=car_wash'] },
  car_repair: { phrase: 'car repair', tags: ['shop=car_repair'] },
  hotel: { phrase: 'hotel', tags: ['tourism=hotel'] },
  hostel: { phrase: 'hostel', tags: ['tourism=hostel'] },
  school: { phrase: 'school', tags: ['amenity=school'] },
  kindergarten: { phrase: 'kindergarten', tags: ['amenity=kindergarten'] },
  museum: { phrase: 'museum', tags: ['tourism=museum'] },
  cinema: { phrase: 'cinema', tags: ['amenity=cinema'] },
  theatre: { phrase: 'theatre', tags: ['amenity=theatre'] },
  park: { phrase: 'park', tags: ['leisure=park'] },
  sports_centre: { phrase: 'sports centre', tags: ['leisure=sports_centre'] },
  hairdresser: { phrase: 'hairdresser', tags: ['shop=hairdresser'] },
  toilets: { phrase: 'toilets', tags: ['amenity=toilets'] },
  station: { phrase: 'station', tags: ['railway=station'] },
  bus_stop: { phrase: 'bus stop', tags: ['highway=bus_stop'] },
};

const tagOf = (item: NominatimObject) => `${item.category}=${item.type}`;

/** Category of an object by its tag; null — the tag is not in the directory. */
function categoryOf(item: NominatimObject): PlaceCategory | null {
  const tag = tagOf(item);
  const found = Object.entries(CATEGORIES).find(([, definition]) => definition.tags.includes(tag));
  return (found?.[0] as PlaceCategory | undefined) ?? null;
}

export function nominatimPlaces(baseUrl: string, http: Http): PlaceSearch {
  return {
    async search({ near, radiusM, category, name, limit }) {
      const { sw, ne } = boundsAround(near, radiusM);
      // With a category, we search by its phrase and filter by name ourselves: a combined Nominatim query returns nothing.
      const url = nominatimUrl(baseUrl, '/search', {
        q: category ? CATEGORIES[category].phrase : (name ?? ''),
        limit: MAX_RESULTS,
        bounded: 1,
        viewbox: `${sw.lon},${ne.lat},${ne.lon},${sw.lat}`, // Nominatim: left, top, right, bottom
        extratags: 1,
      });
      const found = await http.json(url, { schema: nominatimSearchSchema });

      const needle = name?.toLocaleLowerCase('ru');
      const places = found
        .filter((item) => !category || CATEGORIES[category].tags.includes(tagOf(item)))
        .filter((item) => !category || !needle || (item.name ?? '').toLocaleLowerCase('ru').includes(needle))
        .map((item) => toPlace(item, near))
        .filter((place) => place.distanceM <= radiusM) // the square is wider than the circle
        .sort((a, b) => a.distanceM - b.distanceM)
        .slice(0, limit);

      // Exactly 40 came back: the results are cut off, and nearby places may have been missed, since Nominatim does not sort by distance.
      return { places, truncated: found.length === MAX_RESULTS };
    },
  };
}

function toPlace(item: NominatimObject, near: Place['point']): Place {
  const point = { lat: Number(item.lat), lon: Number(item.lon) };
  const tags = item.extratags ?? {};
  return {
    name: item.name?.trim() || null,
    category: categoryOf(item),
    address: streetAddress(item.address),
    point,
    distanceM: distanceMeters(near, point),
    openingHours: tags.opening_hours ?? null,
    phone: tags.phone ?? tags['contact:phone'] ?? null,
    website: tags.website ?? tags['contact:website'] ?? null,
  };
}
