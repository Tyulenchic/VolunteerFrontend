import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installPreloadErrorReload, PRELOAD_RELOAD_WINDOW_MS } from "./preloadError";

function firePreloadError(): Event {
  const event = new Event("vite:preloadError", { cancelable: true });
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

  it("после следующей выкладки снова перезагружает", () => {
    firePreloadError();
    clock += PRELOAD_RELOAD_WINDOW_MS + 1;

    const later = firePreloadError();

    expect(reload).toHaveBeenCalledTimes(2);
    expect(later.defaultPrevented).toBe(true);
  });

  it("без sessionStorage не перезагружает (нельзя защититься от цикла), ошибка остаётся видимой", () => {
    uninstall();
    const broken = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } };
    uninstall = installPreloadErrorReload({ storage: broken, reload, now: () => clock });

    const event = firePreloadError();

    expect(reload).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });
});
