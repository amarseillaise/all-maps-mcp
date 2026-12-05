import * as z from 'zod/v4';
import { MapsError } from '../domain/errors.ts';
import { locationAnswer, locationOutput } from './location.ts';
import { areaInputShape, searchArea } from './area.ts';
import { defineTool } from './tool.ts';

const title = 'Найти координаты по адресу';
const description =
  'Ищет адрес или место и возвращает координаты. route и другие инструменты принимают только координаты — сначала вызовите geocode. Для неоднозначного названия задайте near и radius_m. Пример: query «Кремль, Казань», near { lat: 55.80, lon: 49.10 }.';
const query = z.string().min(1).describe('Адрес или место, например «Москва, Тверская улица 7»');
const shape = {
  ...areaInputShape,
  limit: z.number().int().min(1).max(10).default(3).describe('Сколько результатов вернуть, 1–10'),
};

export const geocodeTool = defineTool('geocode', 'geocoder', (tool, geocoder) => {
  const { lookup } = geocoder;
  if (!lookup) {
    tool.register({ title, description, input: z.object({ query, ...shape }), output: locationOutput }, async ({ query, near, radius_m, strict, limit }) =>
      locationAnswer(await geocoder.geocode({ query, area: searchArea(near, radius_m, strict), limit })),
    );
    return;
  }

  // Only a geocoder that resolves suggestion uri shows the parameter.
  tool.register(
    {
      title,
      description: `${description} Вместо query можно передать uri подсказки из suggest — так находится сама организация, даже если в её адресе нет дома. Пример: uri «ymapsbm1://org?oid=56941838087».`,
      input: z.object({
        query: query.optional(),
        uri: z.string().startsWith('ymapsbm1://').optional().describe('uri подсказки из suggest вместо query, например «ymapsbm1://org?oid=56941838087»'),
        ...shape,
      }),
      output: locationOutput,
    },
    async ({ query, uri, near, radius_m, strict, limit }) => {
      const oneOf = () => new MapsError('invalid_input', 'Нужен ровно один из параметров: query или uri.', { hint: 'Передайте адрес в query или uri подсказки из suggest.' });
      if (uri === undefined) {
        if (query === undefined) throw oneOf();
        return locationAnswer(await geocoder.geocode({ query, area: searchArea(near, radius_m, strict), limit }));
      }
      if (query !== undefined) throw oneOf();
      if (near || radius_m !== undefined || strict !== undefined) {
        throw new MapsError('invalid_input', 'uri задаёт объект целиком: near, radius_m и strict с ним не используются.', { hint: 'Уберите near, radius_m и strict.' });
      }
      return locationAnswer(await lookup(uri));
    },
  );
});
