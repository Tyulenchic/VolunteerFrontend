import { fromSiteWallTime, siteParts } from './siteTime';

const pad = (n: number) => String(n).padStart(2, '0');

/** ISO-время → значение поля datetime-local по времени Тирасполя; пустая строка для пустого или неверного. */
export function toDatetimeLocal(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const p = siteParts(date);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}T${pad(p.h)}:${pad(p.min)}`;
}

/** Значение поля datetime-local (время Тирасполя) → ISO (UTC); null для пустого или неверного. */
export function fromDatetimeLocal(value: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value ?? '');
  if (!m) return null;
  const date = fromSiteWallTime(+m[1], +m[2], +m[3], +m[4], +m[5]);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
