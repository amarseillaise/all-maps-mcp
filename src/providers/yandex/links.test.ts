import { describe, expect, test } from 'bun:test';
import { yandexLinksModule, yandexLinks } from './links.ts';

const a = { lat: 55.7539, lon: 37.6208 };
const b = { lat: 59.9386, lon: 30.3141 };

describe('ссылки Яндекс Карт', () => {
  test('точка: ll и pt используют долготу, широту; координаты округлены до 6 знаков', () => {
    const url = new URL(yandexLinks.point({ point: { lat: 55.7539123456, lon: 37.6208123456 }, zoom: 16, traffic: false }));
    expect(url.searchParams.get('ll')).toBe('37.620812,55.753912');
    expect(url.searchParams.get('pt')).toBe('37.620812,55.753912');
    expect(url.searchParams.get('z')).toBe('16');
    expect(url.searchParams.get('l')).toBe('map');
    expect(url.search).toContain('37.620812,55.753912');
  });

  test('поиск кодирует текст, добавляет центр и масштаб только при наличии', () => {
    const url = new URL(yandexLinks.search({ text: 'кофе и чай', near: a, zoom: 12, traffic: false }));
    expect(url.searchParams.get('text')).toBe('кофе и чай');
    expect(url.searchParams.get('ll')).toBe('37.6208,55.7539');
    expect(url.searchParams.get('z')).toBe('12');
    expect(url.searchParams.get('l')).toBe('map');
    expect(new URL(yandexLinks.search({ text: 'музей', traffic: false })).searchParams.has('ll')).toBe(false);
  });

  test('маршрут использует широту, долготу и все режимы Яндекса', () => {
    const modes = { car: 'auto', transit: 'mt', walk: 'pd', bike: 'bc' } as const;
    for (const [mode, expected] of Object.entries(modes) as [keyof typeof modes, string][]) {
      const url = new URL(yandexLinks.route({ points: [a, b], mode }));
      expect(url.searchParams.get('rtext')).toBe('55.7539,37.6208~59.9386,30.3141');
      expect(url.searchParams.get('rtt')).toBe(expected);
      expect(url.search).toContain('55.7539,37.6208~59.9386,30.3141');
    }
  });

  test('маршрут из больше чем maxRoutePoints точек — ошибка вызывающего', () => {
    expect(yandexLinks.maxRoutePoints).toBe(20);
    const many = Array.from({ length: 21 }, () => a);
    expect(() => yandexLinks.route({ points: many, mode: 'car' })).toThrow('не больше 20');
    expect(yandexLinks.route({ points: many.slice(0, 20), mode: 'car' })).toContain('rtext=');
  });

  test('пробки включают trf на точке и в поиске', () => {
    expect(new URL(yandexLinks.point({ point: a, zoom: 16, traffic: true })).searchParams.get('l')).toBe('map,trf');
    expect(new URL(yandexLinks.search({ text: 'метро', traffic: true })).searchParams.get('l')).toBe('map,trf');
  });

  test('модуль включён без настроек и сети', () => {
    const unused = () => {
      throw new Error('не должен вызываться');
    };
    expect(yandexLinksModule.init({ setting: () => undefined, http: unused, quota: unused, log: () => {} })).toEqual({ links: yandexLinks });
  });
});
