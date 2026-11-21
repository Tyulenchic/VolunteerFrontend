/** Название без «г.», «город», лишних пробелов и регистра — для сравнения. */
const bare = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/(^|[\s,])(г\.|город)\s*/g, '$1').replace(/\s+/g, ' ').trim();

/**
 * Город и адрес одной строкой без повтора: «Днестровск» + «г. Днестровск» → «г. Днестровск»,
 * «Тирасполь» + «ул. Мира, 27» → «Тирасполь, ул. Мира, 27». Если город уже есть в адресе, пишем только адрес.
 */
export function placeLine(city?: string | null, address?: string | null): string {
  const c = city?.trim() ?? '';
  const a = address?.trim() ?? '';
  if (!c) return a;
  if (!a) return c;
  const name = bare(c);
  const parts = bare(a).split(',').map(p => p.trim());
  return name && parts.some(p => p === name || p.split(' ').includes(name)) ? a : `${c}, ${a}`;
}
