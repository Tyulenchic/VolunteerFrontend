import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { FakeServer } from "./test/fakeServer";
import App from "./App";

// Страница входа (без каркаса) и шапка сайта могут упасть при отрисовке — это и проверяем.
const crash = vi.hoisted(() => ({ login: false, header: false }));
vi.mock("./pages/auth/LoginPage", async (importOriginal) => {
  const real = await importOriginal<typeof import("./pages/auth/LoginPage")>();
  return { ...real, LoginPage: () => { if (crash.login) throw new Error("сломанная страница входа"); return <real.LoginPage />; } };
});
vi.mock("./components/afisha/SiteHeader", async (importOriginal) => {
  const real = await importOriginal<typeof import("./components/afisha/SiteHeader")>();
  return { ...real, SiteHeader: () => { if (crash.header) throw new Error("сломанная шапка"); return <real.SiteHeader />; } };
});

const goTo = async (hash: string) => { await act(async () => { window.location.hash = hash; window.dispatchEvent(new HashChangeEvent("hashchange")); }); };

beforeEach(() => {
  cleanup();
  localStorage.clear();
  new FakeServer();
  crash.login = false; crash.header = false;
  window.IntersectionObserver = window.IntersectionObserver ?? (class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof IntersectionObserver);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); window.location.hash = ""; });

describe("граница ошибок в App.tsx (FE-5): там, где нет меню", () => {
  it("падение страницы входа: полноэкранная заглушка с «На главную», без отсылки к несуществующему меню", async () => {
    crash.login = true;
    window.location.hash = "#/login";
    render(<App />);

    expect(await screen.findByText("Что-то пошло не так")).toBeTruthy();
    expect(screen.getByRole("link", { name: "На главную" })).toBeTruthy();
    expect(screen.queryByText(/через меню/)).toBeNull();
  });

  it("падение шапки сайта: та же заглушка, а не «перейдите через меню»", async () => {
    crash.header = true;
    window.location.hash = "#/about";
    render(<App />);

    expect(await screen.findByText("Что-то пошло не так")).toBeTruthy();
    expect(screen.getByRole("link", { name: "На главную" })).toBeTruthy();
    expect(screen.queryByText(/через меню/)).toBeNull();
  });

  it("заглушка сбрасывается переходом на другой адрес", async () => {
    crash.login = true;
    window.location.hash = "#/login";
    render(<App />);
    expect(await screen.findByText("Что-то пошло не так")).toBeTruthy();

    await goTo("#/forgot-password");

    await vi.waitFor(() => expect(screen.queryByText("Что-то пошло не так")).toBeNull());
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
