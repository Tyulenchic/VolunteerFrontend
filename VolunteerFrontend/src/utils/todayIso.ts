/** Сегодняшняя дата по часам компьютера (не по UTC) в виде ГГГГ-ММ-ДД: так её понимает <input type="date">. */
export function todayIso(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
