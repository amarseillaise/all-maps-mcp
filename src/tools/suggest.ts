import * as z from 'zod/v4';
import { SUGGEST_TYPES } from '../domain/suggest.ts';
import { areaInputShape, searchArea } from './area.ts';
import { defineTool } from './tool.ts';

const output = z.object({
  results: z.array(z.object({
    title: z.string(),
    subtitle: z.string().nullable(),
    tags: z.array(z.string()),
    distance_m: z.number().nullable(),
    address: z.string().nullable(),
    uri: z.string().nullable(),
  })),
});

export const suggestTool = defineTool('suggest', 'suggest', (tool, suggester) => {
  tool.register(
    {
      title: 'Подсказать адрес или организацию',
      description:
        'Ищет подсказки по неточному или неполному вводу, в том числе организацию по названию. Координат в подсказках нет: передайте uri в geocode, если он принимает uri, иначе address. Пример: text «вкусвилл на ленина», near { lat: 55.75, lon: 37.62 }.',
      input: z.object({
        text: z.string().min(1).describe('Неполный или неточный запрос, например «вкусвилл на ленина»'),
        ...areaInputShape,
        types: z.array(z.enum(SUGGEST_TYPES)).min(1).refine((types) => new Set(types).size === types.length, 'Типы не должны повторяться').optional().describe('Типы подсказок; по умолчанию все типы'),
        limit: z.number().int().min(1).max(10).default(5).describe('Сколько подсказок вернуть, 1–10'),
      }),
      output,
    },
    async ({ text, near, radius_m, strict, types, limit }) => {
      const suggestions = await suggester.suggest({ text, area: searchArea(near, radius_m, strict), types, limit });
      const results = suggestions.map((item) => ({
        title: item.title,
        subtitle: item.subtitle,
        tags: item.tags,
        distance_m: item.distanceM,
        address: item.address,
        uri: item.uri,
      }));
      const lines = results.length
        ? results.map((item, index) => `${index + 1}. ${[item.title, item.subtitle].filter(Boolean).join(' — ')}${item.address ? ` (${item.address})` : ''}`)
        : ['Ничего не найдено. Уточните запрос или задайте область поиска.'];
      lines.push('Координат в подсказках нет; передайте uri в geocode, если он принимает uri, иначе address.');
      return { data: { results }, text: lines.join('\n') };
    },
  );
});
