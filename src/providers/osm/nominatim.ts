import { defineModule } from '../../modules.ts';
import { nominatimGeocoder } from './nominatim-geocoder.ts';
import { nominatimPlaces } from './nominatim-places.ts';

export const nominatimModule = defineModule({
  id: 'nominatim',
  attribution: '© участники OpenStreetMap',
  provides: ['geocoder', 'places'],
  init: ({ setting, http }) => {
    const baseUrl = (setting('NOMINATIM_URL') ?? 'https://nominatim.openstreetmap.org').replace(/\/$/, '');
    // Один клиент на оба порта: правило Nominatim — не чаще запроса в секунду на всё приложение.
    const client = http({ minIntervalMs: 1_000 });
    return { geocoder: nominatimGeocoder(baseUrl, client), places: nominatimPlaces(baseUrl, client) };
  },
});
