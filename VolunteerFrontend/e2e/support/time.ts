/** Значение для <input type="datetime-local"> в часовом поясе браузера тестов (Europe/Chisinau, см. playwright.config.ts). */
export function localInput(date: Date, timeZone = 'Europe/Chisinau'): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(date).map(p => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

export const hoursFromNow = (h: number) => new Date(Date.now() + h * 3_600_000);
