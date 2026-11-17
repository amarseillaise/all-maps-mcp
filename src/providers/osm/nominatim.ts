import { defineModule } from '../../modules.ts';
import { nominatimGeocoder } from './nominatim-geocoder.ts';
import { nominatimPlaces } from './nominatim-places.ts';

export const nominatimModule = defineModule({
  id: 'nominatim',
  attribution: '© участники OpenStreetMap',
  provides: ['geocoder', 'places'],
  init(context) {
    const baseUrl = (context.setting('NOMINATIM_URL') ?? 'https://nominatim.openstreetmap.org').replace(/\/$/, '');
    const http = context.http({ minIntervalMs: 1_000 });
    return {
      geocoder: nominatimGeocoder(baseUrl, http),
      places: nominatimPlaces(baseUrl, http),
    };
  },
});
