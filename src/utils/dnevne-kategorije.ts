// Pomožne funkcije za datum in številko dnevnega vzpona.

/** Današnji datum v obliki 2026-11-20 (po slovenskem času). */
export function danes(): string {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Ljubljana' });
}

/** Datum 2026-11-20 → "20. 11. 2026". */
export function formatDatuma(datum: string): string {
  const [l, m, d] = datum.split('-');
  return `${+d}. ${+m}. ${l}`;
}

/** Zaporedna številka dnevnega vzpona (prvi je bil 13. 11. 2026). */
export function stevilkaVzpona(datum: string): number {
  return Math.max(1, Math.round((Date.parse(datum) - Date.parse('2026-11-13')) / 864e5) + 1);
}
