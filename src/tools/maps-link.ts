import * as z from 'zod/v4';
import { MapsError } from '../domain/errors.ts';
import { LINK_MODES } from '../domain/links.ts';
import { defineTool, handle, pointSchema, READ_ONLY, sourceFields } from './tool.ts';

const inputSchema = z.object({
  action: z.enum(['point', 'search', 'route']).describe('Что открыть: точку, поиск или маршрут.'),
  point: pointSchema.optional().describe('Точка на карте, например { lat: 55.7539, lon: 37.6208 }.'),
  zoom: z.number().int().min(1).max(19).optional().describe('Масштаб карты от 1 до 19.'),
  text: z.string().optional().describe('Поисковый запрос, например «Красная площадь».'),
  near: pointSchema.optional().describe('Центр поиска, например { lat: 55.7539, lon: 37.6208 }.'),
  points: z.array(pointSchema).optional().describe('Точки маршрута по порядку, от 2 до 10.'),
  mode: z.enum(LINK_MODES).optional().describe('Режим маршрута: car, transit, walk или bike.'),
  traffic: z.boolean().optional().describe('Показать слой пробок; по умолчанию false.'),
});

type Input = z.infer<typeof inputSchema>;

const actionFields = {
  point: ['point', 'zoom', 'traffic'],
  search: ['text', 'near', 'zoom', 'traffic'],
  route: ['points', 'mode'],
} as const;

function invalid(action: Input['action'], message: string): never {
  const required = { point: 'point', search: 'text', route: 'points (от 2 до 10)' }[action];
  throw new MapsError('invalid_input', message, { hint: `Для action="${action}" нужны поля: ${required}; допустимые дополнительные поля: ${actionFields[action].join(', ')}.` });
}

export const mapsLinkTool = defineTool('maps_link', 'links', (server, { module, port }) => {
  server.registerTool(
    'maps_link',
    {
      description:
        'Создаёт ссылку на Яндекс Карты, чтобы открыть место, поиск или маршрут. Ссылка может включать слой пробок и маршрут на общественном транспорте — этих режимов нет в инструменте route.',
      inputSchema,
      outputSchema: z.object({ url: z.string(), ...sourceFields }),
      annotations: READ_ONLY,
    },
    handle(module, async (input) => {
      const { action } = input;
      for (const field of Object.keys(input) as (keyof Input)[]) {
        if (field !== 'action' && input[field] !== undefined && !(actionFields[action] as readonly string[]).includes(field)) {
          invalid(action, `Поле ${field} не используется для этого действия.`);
        }
      }

      let url: string;
      if (action === 'point') {
        if (!input.point) invalid(action, 'Не задана точка.');
        url = port.point({ point: input.point, zoom: input.zoom ?? 16, traffic: input.traffic ?? false });
      } else if (action === 'search') {
        if (!input.text) invalid(action, 'Не задан поисковый текст.');
        url = port.search({ text: input.text, near: input.near, zoom: input.zoom, traffic: input.traffic ?? false });
      } else {
        if (!input.points || input.points.length < 2 || input.points.length > 10) invalid(action, 'Нужно передать от 2 до 10 точек маршрута.');
        url = port.route({ points: input.points, mode: input.mode ?? 'car' });
      }
      return { data: { url }, text: `Откройте в Яндекс Картах: ${url}` };
    }),
  );
});
