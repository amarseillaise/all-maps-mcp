import { defineModule } from '../../modules.ts';
import { nominatimGeocoder } from './nominatim-geocoder.ts';
import { nominatimPlaces } from './nominatim-places.ts';

export const nominatimModule = defineModule({
  id: 'nominatim',
  attribution: '© участники OpenStreetMap',
  provides: ['geocoder', 'places'],
  init: ({ setting, http }) => {
    const baseUrl = (setting('NOMINATIM_URL') ?? 'https://nominatim.openstreetmap.org').replace(/\/$/, '');
    // One client for both ports: the Nominatim rule is no more than one request per second for the whole application.
    const client = http({ minIntervalMs: 1_000 });
    return { geocoder: nominatimGeocoder(baseUrl, client), places: nominatimPlaces(baseUrl, client) };
  },
});
