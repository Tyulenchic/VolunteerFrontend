import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { moderationApi } from "../../api/moderation";
import { NotificationProvider } from "../../context/NotificationContext";
import { AdminNavCountersContext } from "../../utils/adminCounters";
import type { AdminNavCounters } from "../../api/admin";
import { AdminModerationPage } from "./AdminModerationPage";

beforeEach(() => {
  cleanup();
  vi.spyOn(moderationApi, "pendingAvatars").mockResolvedValue({ items: [], totalCount: 0 });
  vi.spyOn(moderationApi, "pendingCovers").mockResolvedValue({ items: [], totalCount: 0 });
});
afterEach(() => { vi.restoreAllMocks(); });

const renderPage = (counters: AdminNavCounters) => render(
  <MemoryRouter>
    <NotificationProvider>
      <AdminNavCountersContext.Provider value={counters}>
        <AdminModerationPage />
      </AdminNavCountersContext.Provider>
    </NotificationProvider>
  </MemoryRouter>,
);

describe("AdminModerationPage tab counters", () => {
  it("shows how many items wait in each moderation section, the same numbers as the menu", () => {
    renderPage({ moderation: { avatars: 2, covers: 1, reports: 3 } });

    expect(screen.getByRole("button", { name: /Аватары/ }).textContent).toContain("Аватаров на проверке: 2");
    expect(screen.getByRole("button", { name: /Обложки/ }).textContent).toContain("Обложек на проверке: 1");
    expect(screen.getByRole("button", { name: /Жалобы/ }).textContent).toContain("Открытых жалоб: 3");
    expect(screen.getByRole("button", { name: /Запрещённые выражения/ }).querySelector("span")).toBeNull();
  });

  it("hides zero counters", () => {
    renderPage({ moderation: { avatars: 0, covers: 0, reports: 4 } });

    expect(screen.getByRole("button", { name: /Аватары/ }).textContent).not.toContain("на проверке");
    expect(screen.getByRole("button", { name: /Обложки/ }).textContent).not.toContain("на проверке");
    expect(screen.getByRole("button", { name: /Жалобы/ }).textContent).toContain("Открытых жалоб: 4");
  });
});
