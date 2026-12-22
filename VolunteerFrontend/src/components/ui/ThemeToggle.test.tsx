import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeToggle } from './ThemeToggle';

describe('ThemeToggle', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} }));
  });

  it('переключает тему сайта и не трогает тему админки', () => {
    render(<ThemeToggle scope="site" />);
    fireEvent.click(screen.getByRole('button', { name: 'Тёмная тема' }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem('vol-admin-theme')).toBeNull();
    expect(screen.getByRole('button', { name: 'Светлая тема' })).toBeTruthy();
  });

  it('кнопка админки меняет только тему админки', () => {
    render(<ThemeToggle scope="admin" />);
    fireEvent.click(screen.getByRole('button', { name: 'Тёмная тема панели управления' }));
    expect(localStorage.getItem('vol-admin-theme')).toBe('dark');
    expect(localStorage.getItem('vol-theme')).toBeNull();
  });
});
