import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { applyThemes, installThemes } from './theme';
import { ThemeToggle } from '../components/ui/ThemeToggle';

/**
 * QA PR #6, тёмная тема. Логика темы живёт в двух копиях: public/theme-init.js (до загрузки React, чтобы не мигало;
 * вынесен из inline-скрипта ради CSP script-src 'self', FE-1) и src/utils/theme.ts (переключатель). Если копии
 * разойдутся, страница мигнёт одной темой и перескочит на другую. Плюс «грязное» хранилище и приватный режим.
 * Проверяется то, что видит пользователь: атрибуты <html>, цвет адресной строки, подпись и иконка кнопки.
 */

const INIT = readFileSync(resolve(__dirname, '../../public/theme-init.js'), 'utf8');
const INDEX = readFileSync(resolve(__dirname, '../../index.html'), 'utf8');
const root = document.documentElement;
const attrs = () => [root.getAttribute('data-theme'), root.getAttribute('data-admin-theme'), document.querySelector('meta[name="theme-color"]')?.getAttribute('content')];

function system(dark: boolean | 'absent') {
  if (dark === 'absent') { vi.stubGlobal('matchMedia', undefined); return; }
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: dark && q.includes('dark'), media: q, addEventListener: () => {}, removeEventListener: () => {} }));
}
function reset() {
  root.removeAttribute('data-theme');
  root.removeAttribute('data-admin-theme');
  document.head.innerHTML = '<meta name="theme-color" content="#F1F6FD" />';
}

beforeEach(() => { cleanup(); localStorage.clear(); reset(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('theme-init.js и theme.ts дают одну и ту же тему (нет мигания при загрузке)', () => {
  const stored = [null, 'light', 'dark', 'purple', '', 'DARK', ' dark'] as const;
  const cases = stored.flatMap(site => stored.map(admin => [site, admin] as const)).flatMap(([s, a]) => [true, false].map(d => [s, a, d] as const));

  it.each(cases)('сайт=%s админка=%s системная тёмная=%s', (site, admin, dark) => {
    system(dark);
    if (site !== null) localStorage.setItem('vol-theme', site);
    if (admin !== null) localStorage.setItem('vol-admin-theme', admin);

    new Function(INIT)();
    const beforeReact = attrs();
    reset();
    applyThemes();
    expect(attrs()).toEqual(beforeReact);
  });

  it('index.html подключает тему файлом до бандла и без inline-скриптов (CSP script-src \'self\')', () => {
    const scripts = [...INDEX.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
    expect(scripts.filter(([, , body]) => body.trim() !== '')).toEqual([]);
    const init = scripts.findIndex(([, a]) => /src="[^"]*theme-init\.js"/.test(a));
    const bundle = scripts.findIndex(([, a]) => /type="module"/.test(a));
    expect(init).toBeGreaterThanOrEqual(0);
    expect(init).toBeLessThan(bundle);
  });

  it('нет matchMedia (старый браузер) — светлая тема, без ошибки, в обеих копиях', () => {
    system('absent');
    expect(() => new Function(INIT)()).not.toThrow();
    const beforeReact = attrs();
    reset();
    expect(() => applyThemes()).not.toThrow();
    expect(attrs()).toEqual(beforeReact);
    expect(beforeReact[0]).toBe('light');
  });

  it('localStorage недоступен (запрет cookie / песочница) — тема по системе, без ошибки, в обеих копиях', () => {
    system(true);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('denied', 'SecurityError'); });
    expect(() => new Function(INIT)()).not.toThrow();
    const beforeReact = attrs();
    reset();
    applyThemes();
    expect(attrs()).toEqual(beforeReact);
    expect(beforeReact.slice(0, 2)).toEqual(['dark', 'dark']);
  });
});

describe('переключатель темы', () => {
  it('клик: светлая → тёмная; на экране — подпись и иконка «вернуть светлую», в <html> dark, адресная строка тёмная', () => {
    system(false);
    installThemes();
    render(<ThemeToggle scope="site" />);
    fireEvent.click(screen.getByRole('button', { name: 'Тёмная тема' }));

    expect(screen.getByRole('button', { name: 'Светлая тема' }).querySelector('i')?.className).toContain('fa-sun');
    expect(attrs()).toEqual(['dark', 'light', '#0B1220']);
  });

  it('хранилище переполнено / приватный режим Safari (setItem бросает) — тема всё равно переключается до перезагрузки', () => {
    system(false);
    installThemes();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('quota', 'QuotaExceededError'); });
    render(<ThemeToggle scope="site" />);
    fireEvent.click(screen.getByRole('button', { name: 'Тёмная тема' }));

    // theme.ts: «приватный режим: тема действует до перезагрузки» — но applyThemes() читает тему снова из хранилища,
    // где ничего не записалось, и кнопка остаётся «Тёмная тема», страница светлая.
    expect(root.getAttribute('data-theme')).toBe('dark');
    expect(screen.getByRole('button', { name: 'Светлая тема' })).toBeTruthy();
  });

  it('двойной клик — тема вернулась к исходной, а не «застряла» между', () => {
    system(false);
    installThemes();
    render(<ThemeToggle scope="admin" />);
    const button = screen.getByRole('button', { name: 'Тёмная тема панели управления' });
    fireEvent.click(button);
    fireEvent.click(button);

    expect(root.getAttribute('data-admin-theme')).toBe('light');
    expect(localStorage.getItem('vol-admin-theme')).toBe('light');
    expect(screen.getByRole('button', { name: 'Тёмная тема панели управления' })).toBeTruthy();
  });

  it('другая вкладка сменила тему — эта вкладка подхватывает без перезагрузки (кнопка тоже)', () => {
    system(false);
    installThemes();
    render(<ThemeToggle scope="site" />);
    localStorage.setItem('vol-theme', 'dark');
    fireEvent(window, new StorageEvent('storage', { key: 'vol-theme', newValue: 'dark' }));

    expect(root.getAttribute('data-theme')).toBe('dark');
    expect(screen.getByRole('button', { name: 'Светлая тема' })).toBeTruthy();
  });

  it('другая вкладка очистила хранилище (выход, localStorage.clear) — тема снова по системе', () => {
    system(true);
    installThemes();
    localStorage.setItem('vol-theme', 'light');
    applyThemes();
    render(<ThemeToggle scope="site" />);
    localStorage.clear();
    fireEvent(window, new StorageEvent('storage', { key: null }));

    expect(root.getAttribute('data-theme')).toBe('dark');
  });
});
