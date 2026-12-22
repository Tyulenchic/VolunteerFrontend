/**
 * Всё время на сайте показывается по Тирасполю (часовой пояс Молдовы, Europe/Chisinau), где бы ни был компьютер.
 * Сервер хранит и отдаёт время в UTC; здесь — перевод в часы Тирасполя для показа и обратно для полей ввода.
 */
export const SITE_TIME_ZONE = 'Europe/Chisinau';

export type SiteParts = { y: number; m: number; d: number; h: number; min: number };

const partsFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: SITE_TIME_ZONE, hourCycle: 'h23',
  year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
});

/** Год, месяц (1–12), день, час и минута момента времени по Тирасполю. */
export function siteParts(value: string | number | Date): SiteParts {
  const date = value instanceof Date ? value : new Date(value);
  const p: Record<string, number> = {};
  for (const part of partsFormat.formatToParts(date)) if (part.type !== 'literal') p[part.type] = Number(part.value);
  return { y: p.year, m: p.month, d: p.day, h: p.hour === 24 ? 0 : p.hour, min: p.minute };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Календарный день по Тирасполю, «2026-12-15». */
export const siteDayKey = (value: string | number | Date): string => {
  const p = siteParts(value);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
};

/** Разница в календарных днях по Тирасполю: 0 — тот же день, 1 — завтра, -1 — вчера. */
export function siteDayDiff(value: string | number | Date, now: string | number | Date = Date.now()): number {
  const a = siteParts(value), b = siteParts(now);
  return Math.round((Date.UTC(a.y, a.m - 1, a.d) - Date.UTC(b.y, b.m - 1, b.d)) / 86_400_000);
}

/** Часы и минуты по Тирасполю, записанные как время по UTC: разница с настоящим UTC и есть сдвиг пояса. */
const offsetMs = (t: number) => {
  const p = siteParts(t);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.min) - Math.floor(t / 60_000) * 60_000;
};

/** Время на часах Тирасполя (год, месяц 1–12, день, час, минута) → момент времени. */
export function fromSiteWallTime(y: number, m: number, d: number, h = 0, min = 0): Date {
  const wall = Date.UTC(y, m - 1, d, h, min);
  let t = wall - offsetMs(wall);
  t = wall - offsetMs(t); // второй шаг — для дней перехода на летнее и зимнее время
  return new Date(t);
}

/**
 * Даты на сайте форматируются по Тирасполю без правки каждого места: toLocaleString и родственные методы
 * получают часовой пояс сайта, если вызов не назвал свой. Вызывается один раз при запуске приложения.
 */
export function installSiteTimeZone(): void {
  const proto = Date.prototype as Date & { __siteTimeZone?: boolean };
  if (proto.__siteTimeZone) return;
  for (const name of ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString'] as const) {
    const original = proto[name];
    proto[name] = function (this: Date, locales?: Intl.LocalesArgument, options?: Intl.DateTimeFormatOptions) {
      return original.call(this, locales, { timeZone: SITE_TIME_ZONE, ...options });
    } as typeof original;
  }
  proto.__siteTimeZone = true;
}
