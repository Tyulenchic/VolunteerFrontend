import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyThemes, resolveTheme, setTheme, storedTheme } from './theme';

function mockSystem(dark: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: dark && q.includes('dark'), media: q,
    addEventListener: () => {}, removeEventListener: () => {},
  }));
}

describe('темы сайта и админки', () => {
  beforeEach(() => { localStorage.clear(); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('без выбора пользователя берёт системную тему', () => {
    mockSystem(true);
    expect(storedTheme('site')).toBeNull();
    expect(resolveTheme('site')).toBe('dark');
    expect(resolveTheme('admin')).toBe('dark');
    mockSystem(false);
    expect(resolveTheme('site')).toBe('light');
  });

  it('выбор сохраняется и ставит атрибут на <html>', () => {
    mockSystem(false);
    setTheme('site', 'dark');
    expect(localStorage.getItem('vol-theme')).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('тема админки не зависит от темы сайта', () => {
    mockSystem(false);
    setTheme('site', 'dark');
    setTheme('admin', 'light');
    applyThemes();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(document.documentElement.getAttribute('data-admin-theme')).toBe('light');
    setTheme('admin', 'dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(resolveTheme('site')).toBe('dark');
  });

  it('мусор в хранилище игнорируется', () => {
    mockSystem(true);
    localStorage.setItem('vol-admin-theme', 'purple');
    expect(resolveTheme('admin')).toBe('dark');
  });
});
