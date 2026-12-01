import * as z from 'zod/v4';
import { MapsError } from '../domain/errors.ts';
import { MARKER_COLORS } from '../domain/static-map.ts';
import { plural } from './format.ts';
import { defineTool, pointSchema } from './tool.ts';

export const staticMapTool = defineTool('static_map', 'staticMap', (tool, staticMap) => {
  tool.register(
    {
      title: 'Показать карту',
      description:
        'Возвращает картинку карты с метками и/или линией. Для маршрута сначала вызовите route с geometry: true и передайте его path сюда; линия ограничена 100 точками. Пример: markers [{ point: { lat: 55.75, lon: 37.62 }, label: 1 }].',
      input: z.object({
        markers: z.array(z.object({
          point: pointSchema,
          label: z.number().int().min(1).max(99).optional().describe('Число на метке, 1–99'),
          color: z.enum(MARKER_COLORS).optional().describe('Цвет метки'),
        })).max(20).optional().describe('До 20 меток'),
        path: z.array(pointSchema).min(2).max(100).optional().describe('Линия из 2–100 точек, например path из route с geometry: true'),
        center: pointSchema.optional().describe('Центр карты; задаётся вместе с zoom'),
        zoom: z.number().int().min(0).max(21).optional().describe('Масштаб карты 0–21; задаётся вместе с center'),
        width: z.number().int().min(100).max(650).default(650).describe('Ширина изображения, 100–650 пикселей'),
        height: z.number().int().min(100).max(450).default(450).describe('Высота изображения, 100–450 пикселей'),
        theme: z.enum(['light', 'dark']).default('light').describe('Тема карты'),
      }),
      output: z.object({ width: z.number(), height: z.number(), markers: z.number(), path_points: z.number() }),
      image: true,
    },
    async ({ markers, path, center, zoom, width, height, theme }) => {
      if ((center === undefined) !== (zoom === undefined)) {
        throw new MapsError('invalid_input', 'center и zoom задаются только вместе.', { hint: 'Передайте оба параметра или уберите оба.' });
      }
      if (!markers?.length && !path && !center) {
        throw new MapsError('invalid_input', 'Нужен хотя бы один параметр: markers, path или center.', { hint: 'Добавьте метки, линию или центр карты.' });
      }

      const image = await staticMap.render({
        markers: markers ?? [],
        ...(path && { path }),
        ...(center && zoom !== undefined && { view: { center, zoom } }),
        width,
        height,
        theme,
      });
      const pathPoints = path?.length ?? 0;
      const markerCount = markers?.length ?? 0;
      return {
        data: { width, height, markers: markerCount, path_points: pathPoints },
        text: `Карта ${width}×${height}: ${markerCount} ${plural(markerCount, ['метка', 'метки', 'меток'])}${pathPoints ? `, линия из ${pathPoints} ${plural(pathPoints, ['точки', 'точек', 'точек'])}` : ''}`,
        image,
      };
    },
  );
});
