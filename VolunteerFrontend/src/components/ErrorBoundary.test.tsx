import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { AuthProvider } from "../context/AuthContext";
import { NotificationProvider } from "../context/NotificationContext";
import { ErrorBoundary } from "./ErrorBoundary";
import { Layout } from "./Layout";

function BrokenPage(): never {
  throw new Error("сломанный раздел");
}

function GoToWorkingPage() {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate("/ok")}>перейти</button>;
}

/** Дерево как в main.tsx и App.tsx: общая граница снаружи, внутри провайдеры и HashRouter-подобный роутер без своей обработки ошибок. */
function renderSite(initial: string) {
  render(
    <ErrorBoundary>
      <NotificationProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={[initial]}>
            <GoToWorkingPage />
            <Routes>
              <Route path="/broken" element={<Layout><BrokenPage /></Layout>} />
              <Route path="/ok" element={<Layout><p>Рабочая страница</p></Layout>} />
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </NotificationProvider>
    </ErrorBoundary>,
  );
}

beforeEach(() => {
  cleanup();
  localStorage.clear();
  window.IntersectionObserver = window.IntersectionObserver ?? (class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof IntersectionObserver);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); });

describe("ErrorBoundary на уровне маршрута (FE-5)", () => {
  it("ошибка в одном разделе не закрывает шапку сайта", () => {
    renderSite("/broken");

    expect(screen.getByRole("alert").textContent).toContain("Этот раздел не смог отобразиться");
    expect(screen.queryByText("Что-то пошло не так")).toBeNull();
    expect(screen.getByRole("banner")).toBeTruthy();
  });

  it("заглушка сбрасывается при переходе на другую страницу", () => {
    renderSite("/broken");
    expect(screen.getByRole("alert")).toBeTruthy();

    fireEvent.click(screen.getByText("перейти"));

    expect(screen.getByText("Рабочая страница")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("сбой загрузки файла страницы (NEW-25)", () => {
  function BrokenChunk(): never {
    throw new TypeError("Failed to fetch dynamically imported module: https://site/assets/EventsPage-abc123.js");
  }

  it("не предлагает бесполезное «Попробовать снова», только перезагрузку", () => {
    render(<ErrorBoundary variant="section"><BrokenChunk /></ErrorBoundary>);

    expect(screen.queryByRole("button", { name: "Попробовать снова" })).toBeNull();
    expect(screen.getByRole("button", { name: "Обновить страницу" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("новая версия сайта");
  });

  it("обычная ошибка отрисовки по-прежнему даёт «Попробовать снова»", () => {
    render(<ErrorBoundary variant="section"><BrokenPage /></ErrorBoundary>);

    expect(screen.getByRole("button", { name: "Попробовать снова" })).toBeTruthy();
  });
});
