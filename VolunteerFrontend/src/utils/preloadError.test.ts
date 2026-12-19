import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installPreloadErrorReload, PRELOAD_RELOAD_WINDOW_MS } from "./preloadError";

const OLD_CHUNK = "https://example.test/assets/EventsPage-OLD1.js";
const NEXT_DEPLOY_CHUNK = "https://example.test/assets/EventsPage-NEW2.js";

/** Как в Vite: событие с payload = ошибка импорта, cancelable. */
function firePreloadError(chunk = OLD_CHUNK): Event {
  const event = new Event("vite:preloadError", { cancelable: true }) as Event & { payload?: unknown };
  event.payload = new TypeError(`Failed to fetch dynamically imported module: ${chunk}`);
  window.dispatchEvent(event);
  return event;
}

let uninstall: () => void = () => {};
let clock = 1_000_000;
const reload = vi.fn();

beforeEach(() => {
  sessionStorage.clear();
  reload.mockReset();
  clock = 1_000_000;
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  uninstall = installPreloadErrorReload({ reload, now: () => clock });
});
afterEach(() => { uninstall(); vi.restoreAllMocks(); });

describe("vite:preloadError (FE-5)", () => {
  it("перезагружает вкладку один раз и не даёт ошибке импорта всплыть", () => {
    const event = firePreloadError();

    expect(reload).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it("не перезагружает по кругу: повтор сразу после перезагрузки уходит в ErrorBoundary", () => {
    firePreloadError();
    clock += 2_000; // вкладка перезагрузилась, а чанк опять не нашёлся

    const again = firePreloadError();

    expect(reload).toHaveBeenCalledTimes(1);
    expect(again.defaultPrevented).toBe(false);
  });

  it("медленная сеть: тот же файл не найден через 15 с после перезагрузки — второй перезагрузки нет (NEW-26)", () => {
    firePreloadError();
    clock += 15_000;

    const again = firePreloadError();

    expect(reload).toHaveBeenCalledTimes(1);
    expect(again.defaultPrevented).toBe(false);
  });

  it("тот же недоступный файл не перезагружает и через полчаса — цикла нет при любой скорости загрузки", () => {
    firePreloadError();
    clock += 30 * 60_000;

    const again = firePreloadError();

    expect(reload).toHaveBeenCalledTimes(1);
    expect(again.defaultPrevented).toBe(false);
  });

  it("окно не меньше минуты: другой файл сразу после перезагрузки тоже уходит в ErrorBoundary", () => {
    expect(PRELOAD_RELOAD_WINDOW_MS).toBeGreaterThanOrEqual(60_000);
    firePreloadError();
    clock += 20_000;

    const other = firePreloadError(NEXT_DEPLOY_CHUNK);

    expect(reload).toHaveBeenCalledTimes(1);
    expect(other.defaultPrevented).toBe(false);
  });

  it("после следующей выкладки (другой файл, позже окна) снова перезагружает", () => {
    firePreloadError();
    clock += PRELOAD_RELOAD_WINDOW_MS + 1;

    const later = firePreloadError(NEXT_DEPLOY_CHUNK);

    expect(reload).toHaveBeenCalledTimes(2);
    expect(later.defaultPrevented).toBe(true);
  });

  it("Safari не называет файл: вторая такая ошибка не перезагружает и через 5 минут", () => {
    const safari = () => {
      const event = new Event("vite:preloadError", { cancelable: true }) as Event & { payload?: unknown };
      event.payload = new TypeError("Importing a module script failed.");
      window.dispatchEvent(event);
      return event;
    };
    expect(safari().defaultPrevented).toBe(true);
    clock += 5 * 60_000;

    const again = safari();

    expect(reload).toHaveBeenCalledTimes(1);
    expect(again.defaultPrevented).toBe(false);
  });

  it("без sessionStorage не перезагружает (нельзя защититься от цикла), ошибка остаётся видимой", () => {
    uninstall();
    const broken = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } };
    uninstall = installPreloadErrorReload({ storage: broken, reload, now: () => clock });

    const event = firePreloadError();

    expect(reload).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it("хранилище заблокировано браузером (сам window.sessionStorage бросает SecurityError): старт не падает, перезагрузки нет", () => {
    uninstall();
    const original = Object.getOwnPropertyDescriptor(window, "sessionStorage")!;
    Object.defineProperty(window, "sessionStorage", { configurable: true, get() { throw new DOMException("The operation is insecure.", "SecurityError"); } });
    try {
      expect(() => { uninstall = installPreloadErrorReload({ reload, now: () => clock }); }).not.toThrow();

      const event = firePreloadError();

      expect(reload).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(false);
    } finally {
      Object.defineProperty(window, "sessionStorage", original);
    }
  });
});
