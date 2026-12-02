import * as z from 'zod/v4';
import { MapsError } from '../domain/errors.ts';
import { defineTool, pointSchema } from './tool.ts';

const inputSchema = z.object({
  action: z.enum(['point', 'search']).describe('Что открыть: точку или поиск.'),
  point: pointSchema.optional().describe('Точка на карте, например { lat: 55.7539, lon: 37.6208 }.'),
  zoom: z.number().int().min(1).max(19).optional().describe('Масштаб карты от 1 до 19.'),
  text: z.string().min(1).optional().describe('Поисковый запрос, например «Красная площадь».'),
  near: pointSchema.optional().describe('Центр поиска, например { lat: 55.7539, lon: 37.6208 }.'),
  traffic: z
    .boolean()
    .optional()
    .describe('Показать слой пробок; по умолчанию false.'),
});

type Input = z.infer<typeof inputSchema>;

const actionFields = {
  point: { required: 'point', optional: ['zoom', 'traffic'] },
  search: { required: 'text', optional: ['near', 'zoom', 'traffic'] },
} as const;

function invalid(action: Input['action'], message: string): never {
  const { required, optional } = actionFields[action];
  throw new MapsError('invalid_input', message, { hint: `Для action="${action}" нужно поле ${required}; можно добавить: ${optional.join(', ')}.` });
}

export const mapsLinkTool = defineTool('maps_link', 'links', (tool, port) => {
  tool.register(
    {
      title: 'Ссылка на Яндекс Карты',
      description:
        'Ссылка, чтобы открыть место или поиск в Яндекс Картах, в том числе со слоем пробок. Для маршрута — route_links. Пример: action «search», text «аптека», near { lat: 55.7539, lon: 37.6208 }, traffic true.',
      input: inputSchema,
      output: z.object({ url: z.string() }),
    },
    async (input) => {
      const { action } = input;
      const allowed: readonly string[] = [actionFields[action].required, ...actionFields[action].optional];
      for (const field of Object.keys(input) as (keyof Input)[]) {
        if (field !== 'action' && input[field] !== undefined && !allowed.includes(field)) {
          invalid(action, `Поле ${field} не используется для этого действия.`);
        }
      }

      let url: string;
      if (action === 'point') {
        if (!input.point) invalid(action, 'Не задана точка.');
        url = port.point({ point: input.point, zoom: input.zoom ?? 16, traffic: input.traffic ?? false });
      } else {
        if (!input.text) invalid(action, 'Не задан поисковый текст.');
        url = port.search({ text: input.text, near: input.near, zoom: input.zoom, traffic: input.traffic ?? false });
      }
      return { data: { url }, text: `Откройте в Яндекс Картах: ${url}` };
    },
  );
});
