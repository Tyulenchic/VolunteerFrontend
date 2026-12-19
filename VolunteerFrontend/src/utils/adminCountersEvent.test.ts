// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { announceAdminCountersChanged } from './adminCountersEvent';

type FakeWindow = Pick<Window, 'setTimeout' | 'clearTimeout' | 'dispatchEvent'>;
const g = globalThis as { window?: FakeWindow };

afterEach(() => {
  delete g.window;
  vi.useRealTimers();
});

describe('announceAdminCountersChanged', () => {
  it('отложенный сигнал не падает, если окно убрали до срабатывания таймера', () => {
    vi.useFakeTimers();
    const dispatchEvent = vi.fn(() => true);
    g.window = {
      setTimeout: ((cb: () => void, ms?: number) => setTimeout(cb, ms)) as unknown as Window['setTimeout'],
      clearTimeout: ((id?: number) => clearTimeout(id)) as Window['clearTimeout'],
      dispatchEvent,
    };
    announceAdminCountersChanged();
    // Так бывает в тестах: jsdom убран после последнего теста файла, а таймер ещё висит.
    delete g.window;
    expect(() => vi.advanceTimersByTime(300)).not.toThrow();
    expect(dispatchEvent).not.toHaveBeenCalled();
  });

  it('пока окно есть, несколько вызовов подряд дают один сигнал', () => {
    vi.useFakeTimers();
    const dispatchEvent = vi.fn(() => true);
    g.window = {
      setTimeout: ((cb: () => void, ms?: number) => setTimeout(cb, ms)) as unknown as Window['setTimeout'],
      clearTimeout: ((id?: number) => clearTimeout(id)) as Window['clearTimeout'],
      dispatchEvent,
    };
    announceAdminCountersChanged();
    announceAdminCountersChanged();
    vi.advanceTimersByTime(300);
    expect(dispatchEvent).toHaveBeenCalledTimes(1);
  });
});
