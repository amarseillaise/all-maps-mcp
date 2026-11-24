import * as z from 'zod/v4';
import { MapsError } from '../domain/errors.ts';
import { LINK_MODES } from '../domain/links.ts';
import { defineTool, pointSchema } from './tool.ts';

const inputSchema = z.object({
  action: z.enum(['point', 'search', 'route']).describe('Что открыть: точку, поиск или маршрут.'),
  point: pointSchema.optional().describe('Точка на карте, например { lat: 55.7539, lon: 37.6208 }.'),
  zoom: z.number().int().min(1).max(19).optional().describe('Масштаб карты от 1 до 19.'),
  text: z.string().min(1).optional().describe('Поисковый запрос, например «Красная площадь».'),
  near: pointSchema.optional().describe('Центр поиска, например { lat: 55.7539, lon: 37.6208 }.'),
  points: z.array(pointSchema).min(2).max(10).optional().describe('Точки маршрута по порядку, от 2 до 10.'),
  mode: z.enum(LINK_MODES).optional().describe('Режим маршрута: car, transit, walk или bike.'),
  traffic: z
    .boolean()
    .optional()
    .describe('Показать слой пробок; только для action «point» и «search», по умолчанию false. В ссылке на маршрут Яндекс слой не принимает: пробки на маршруте включают в самих Картах.'),
});

type Input = z.infer<typeof inputSchema>;

// No traffic for route: Yandex docs say a route link cannot set map layers, they stay as in the user's last session.
const actionFields = {
  point: { required: 'point', optional: ['zoom', 'traffic'] },
  search: { required: 'text', optional: ['near', 'zoom', 'traffic'] },
  route: { required: 'points', optional: ['mode'] },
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
        'Ссылка, чтобы открыть место, поиск или маршрут в Яндекс Картах. В Картах доступны пробки и общественный транспорт — их нет в инструменте route. Пример: action «route», points [две точки], mode «transit».',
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
      } else if (action === 'search') {
        if (!input.text) invalid(action, 'Не задан поисковый текст.');
        url = port.search({ text: input.text, near: input.near, zoom: input.zoom, traffic: input.traffic ?? false });
      } else {
        if (!input.points) invalid(action, 'Не заданы точки маршрута.');
        url = port.route({ points: input.points, mode: input.mode ?? 'car' });
      }
      return { data: { url }, text: `Откройте в Яндекс Картах: ${url}` };
    },
  );
});
