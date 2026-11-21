/** Расстояние по-человечески: до километра — метры, дальше — км с одним знаком. */
export function distanceText(meters: number): string {
  return meters < 1_000 ? `${Math.round(meters)} м` : `${(meters / 1_000).toFixed(1).replace('.', ',')} км`;
}

/** Время по-человечески: минуты, а от часа — часы и минуты. */
export function durationText(seconds: number): string {
  if (seconds < 30) return 'меньше минуты'; // «0 мин» у коротких шагов маршрута выглядит как ошибка
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} мин`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder ? `${hours} ч ${remainder} мин` : `${hours} ч`;
}

/** Русское склонение после числа: 1 метка, 2 метки, 5 меток, 21 метка. */
export function plural(count: number, [one, few, many]: [string, string, string]): string {
  const tens = count % 100;
  const units = count % 10;
  if (tens >= 11 && tens <= 14) return many;
  if (units === 1) return one;
  return units >= 2 && units <= 4 ? few : many;
}
