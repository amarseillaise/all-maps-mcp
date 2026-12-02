import * as z from 'zod/v4';
import { LINK_MODES, routeParts } from '../domain/links.ts';
import { defineTool, pointSchema } from './tool.ts';

export const routeLinksTool = defineTool('route_links', 'links', (tool, port) => {
  tool.register(
    {
      title: 'Ссылки на маршрут в Яндекс Картах',
      description:
        'Ссылки, чтобы открыть маршрут по точкам в Яндекс Картах: от 2 до 32 точек по порядку; считается каждая точка, включая начало и конец. ' +
        `Яндекс Карты принимают в одной ссылке не больше ${port.maxRoutePoints} точек, поэтому длинный маршрут режется на части, которые водитель открывает одну за другой: ` +
        'каждая следующая часть начинается с последней точки предыдущей. Для каждой части даны url и from_index, to_index — включительно, номера в списке points. ' +
        'Ссылка не включает режим грузовика: в приложении его включают вручную. ' +
        'Пример: points из 32 точек (старт, 30 остановок, возврат на старт) дают две ссылки: точки 0–19 и 19–31; mode «car» по умолчанию.',
      input: z.object({
        points: z.array(pointSchema).min(2).max(32).describe('Точки маршрута по порядку, от 2 до 32, например [{ lat: 55.7539, lon: 37.6208 }, { lat: 55.8263, lon: 37.6377 }]'),
        mode: z.enum(LINK_MODES).optional().describe('Режим маршрута: car (по умолчанию), transit, walk или bike. Режима грузовика нет'),
      }),
      output: z.object({
        links: z
          .array(
            z.object({
              url: z.string().describe('Ссылка на эту часть маршрута'),
              from_index: z.number().int().describe('Индекс первой точки части в points, с нуля'),
              to_index: z.number().int().describe('Индекс последней точки части в points, включительно'),
            }),
          )
          .describe('Части по порядку; to_index части равен from_index следующей'),
        max_points_per_link: z.number().int().describe('Сколько точек Яндекс Карты принимают в одной ссылке'),
      }),
    },
    async ({ points, mode }) => {
      const links = routeParts(points.length, port.maxRoutePoints).map(({ from, to }) => ({
        url: port.route({ points: points.slice(from, to + 1), mode: mode ?? 'car' }),
        from_index: from,
        to_index: to,
      }));
      const lines = links.map((link, index) => `Часть ${index + 1}, точки ${link.from_index + 1}–${link.to_index + 1}: ${link.url}`);
      const text = [...lines, '', 'Режим грузовика ссылка не включает: в приложении Яндекс Карт его включают вручную.'].join('\n');
      return { data: { links, max_points_per_link: port.maxRoutePoints }, text };
    },
  );
});
