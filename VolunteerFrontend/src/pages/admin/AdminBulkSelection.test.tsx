import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { adminApi } from "../../api/admin";
import { apiClient } from "../../api/client";
import { ConfirmProvider } from "../../components/ui/ConfirmDialog";
import { NotificationProvider } from "../../context/NotificationContext";
import type { AdminEventListDto } from "../../types/admin";
import { resetAdminPrefsCache } from "../../utils/adminPrefs";
import { AdminEventsPage } from "./AdminEventsPage";

// Списки по 50–130 строк: под нагрузкой полного прогона отрисовка дольше секунды по умолчанию.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

const auth = vi.hoisted(() => ({ id: "admin-1" }));
vi.mock("../../context/AuthContext", () => ({
  useAuth: () => ({ user: { id: auth.id, role: "Admin" }, isSystemAdmin: true, canUse: () => true }),
}));

const event = (i: number): AdminEventListDto => ({
  id: `e${i}`, title: `Событие ${i}`, startsAt: "2026-06-02T10:00:00Z", endsAt: "2026-06-02T14:00:00Z", location: "Тирасполь",
  totalParticipations: 0, approvedParticipations: 0, freeSlots: -1, createdAt: "2026-05-01T10:00:00Z", createdBy: "Анна", status: "Draft",
});
const ALL = Array.from({ length: 130 }, (_, i) => event(i + 1));

let getEvents: MockInstance<typeof adminApi.getEvents>;
beforeEach(() => {
  cleanup();
  localStorage.clear();
  resetAdminPrefsCache();
  auth.id = "admin-1";
  getEvents = vi.spyOn(adminApi, "getEvents").mockImplementation(async (skip = 0, take = 20) => ({ Items: ALL.slice(skip, skip + take), Total: ALL.length }) as never);
});
afterEach(() => { vi.restoreAllMocks(); });

const renderPage = () => render(
  <NotificationProvider><ConfirmProvider><MemoryRouter><AdminEventsPage /></MemoryRouter></ConfirmProvider></NotificationProvider>,
);
const bar = () => screen.getByRole("toolbar");
const sizes = () => screen.getByRole("group", { name: "Показывать по" });
const nextPage = () => fireEvent.click(screen.getByRole("button", { name: /Далее/ }));

describe("Bulk selection in an admin list (events)", () => {
  it("shows the actions panel with the counter only after something is selected, and cancel brings the normal list back", async () => {
    renderPage();
    await screen.findByText("Событие 1");
    expect(screen.queryByRole("toolbar", { name: "Действия с выбранными" })).toBeNull();

    fireEvent.click(screen.getByRole("checkbox", { name: "Выбрать: Событие 1" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Выбрать: Событие 2" }));
    expect(within(bar()).getByText("Выбрано: 2")).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Выбрать: Событие 1" }).closest(".is-selected")).toBeTruthy();

    fireEvent.click(within(bar()).getByRole("button", { name: "Отменить выделение" }));
    expect(screen.queryByRole("toolbar", { name: "Действия с выбранными" })).toBeNull();
    expect(screen.getByRole("checkbox", { name: "Выбрать: Событие 1" }).closest(".is-selected")).toBeNull();
  });

  it("Esc also cancels the selection", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Выбрать: Событие 3" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("toolbar", { name: "Действия с выбранными" })).toBeNull();
  });

  it("keeps the selection across pages and tells the page from all results", async () => {
    renderPage();
    await screen.findByText("Событие 1");
    fireEvent.click(screen.getByRole("checkbox", { name: "Выбрать все на странице" }));
    expect(within(bar()).getByText("Выбрано: 50")).toBeTruthy();
    expect(within(bar()).getByRole("button", { name: "Выбрать все 130" })).toBeTruthy();

    nextPage();
    await screen.findByText("Событие 51");
    expect(within(bar()).getByText("Выбрано: 50"));
    fireEvent.click(screen.getByRole("checkbox", { name: "Выбрать: Событие 51" }));
    expect(within(bar()).getByText("Выбрано: 51")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Назад/ }));
    await screen.findByText("Событие 1");
    expect((screen.getByRole("checkbox", { name: "Выбрать: Событие 1" }) as HTMLInputElement).checked).toBe(true);
  });

  it("deletes only the selected events after a confirmation", async () => {
    const post = vi.spyOn(apiClient, "post").mockResolvedValue({ data: { done: 2, skipped: 0, reasons: [] } } as never);
    renderPage();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Выбрать: Событие 1" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Выбрать: Событие 4" }));
    fireEvent.click(within(bar()).getByRole("button", { name: /Удалить/ }));

    const dialog = await screen.findByRole("dialog");
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Отмена" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(post).not.toHaveBeenCalled();

    fireEvent.click(within(bar()).getByRole("button", { name: /Удалить/ }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Удалить" }));
    expect(await screen.findByText("Удалено: 2")).toBeTruthy();
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith("/api/admin/bulk/events", { action: "delete", ids: ["e1", "e4"] });
  });

  it("changes the status of all filter results, without the records unticked by hand", async () => {
    const post = vi.spyOn(apiClient, "post").mockResolvedValue({ data: { done: 129, skipped: 0, reasons: [] } } as never);
    renderPage();
    await screen.findByText("Событие 1");
    fireEvent.click(screen.getByRole("checkbox", { name: "Выбрать все на странице" }));
    fireEvent.click(within(bar()).getByRole("button", { name: "Выбрать все 130" }));
    expect(within(bar()).getByText("Выбраны все: 130")).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "Выбрать: Событие 2" }));
    expect(within(bar()).getByText("Выбраны все: 129")).toBeTruthy();

    fireEvent.click(within(bar()).getByRole("button", { name: /Статус/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Опубликовать" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Все результаты текущего фильтра: 129/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Опубликовать" }));

    await screen.findByText("Опубликовано: 129");
    const sent = post.mock.calls.map(c => (c[1] as { ids: string[] }).ids).flat();
    expect(sent).toHaveLength(129);
    expect(sent).not.toContain("e2");
    expect(post.mock.calls.every(c => (c[1] as { action: string }).action === "publish")).toBe(true);
    // the ids were collected page by page, at most 100 at a time
    expect(getEvents.mock.calls.some(c => c[1] === 100)).toBe(true);
  });
});

describe("Page size 50 / 100 / Все", () => {
  it("asks the server for the chosen size and remembers it for this administrator only", async () => {
    renderPage();
    await screen.findByText("Событие 1");
    expect(getEvents).toHaveBeenLastCalledWith(0, 50, undefined, undefined);

    fireEvent.click(within(sizes()).getByRole("button", { name: "100" }));
    await screen.findByText("Событие 100");
    expect(getEvents).toHaveBeenLastCalledWith(0, 100, undefined, undefined);

    cleanup();
    renderPage();
    await screen.findByText("Событие 100");
    expect((within(sizes()).getByRole("button", { name: "100" })).getAttribute("aria-pressed")).toBe("true");

    cleanup();
    resetAdminPrefsCache();
    auth.id = "admin-2";
    renderPage();
    await screen.findByText("Событие 1");
    expect((within(sizes()).getByRole("button", { name: "50" })).getAttribute("aria-pressed")).toBe("true");
  });

  it("«Все» loads in portions of 100 and never everything at once", async () => {
    renderPage();
    await screen.findByText("Событие 1");
    fireEvent.click(within(sizes()).getByRole("button", { name: "Все" }));
    await screen.findByText("Показано 100 из 130");
    expect(getEvents.mock.calls.every(c => (c[1] as number) <= 100)).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Загрузить ещё" }));
    await screen.findByText("Показано 130 из 130");
    expect(screen.getByText("Событие 130")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Загрузить ещё" })).toBeNull();
  });
});
