/** Human-friendly distance: under a kilometer in meters, beyond that in km with one decimal. */
export function distanceText(meters: number): string {
  return meters < 1_000 ? `${Math.round(meters)} м` : `${(meters / 1_000).toFixed(1).replace('.', ',')} км`;
}

/** Human-friendly time: minutes, and from one hour on, hours and minutes. */
export function durationText(seconds: number): string {
  if (seconds < 30) return 'меньше минуты'; // "0 min" on short route steps looks like an error
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} мин`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder ? `${hours} ч ${remainder} мин` : `${hours} ч`;
}

/** Russian plural: picks the "one", "few" or "many" form of a noun for a count, e.g. 1, 2–4, 5+, and 21 uses "one". */
export function plural(count: number, [one, few, many]: [string, string, string]): string {
  const tens = count % 100;
  const units = count % 10;
  if (tens >= 11 && tens <= 14) return many;
  if (units === 1) return one;
  return units >= 2 && units <= 4 ? few : many;
}
