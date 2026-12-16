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
  getEvents = vi.spyOn(adminApi, "getEvents").mockImplementation(async (skip = 0, take = 20) => ({
    Items: ALL.slice(skip, skip + take), Total: ALL.length,
    StatusCounts: ALL.reduce<Record<string, number>>((m, e) => ({ ...m, [e.status]: (m[e.status] ?? 0) + 1 }), {}),
  }) as never);
});
afterEach(() => { vi.restoreAllMocks(); });

const renderPage = () => render(
  <NotificationProvider><ConfirmProvider><MemoryRouter><AdminEventsPage /></MemoryRouter></ConfirmProvider></NotificationProvider>,
);
const bar = () => screen.getByRole("toolbar");
const sizes = () => screen.getByRole("group", { name: "Показывать по" });
const nextPage = () => fireEvent.click(screen.getByRole("button", { name: /Далее/ }));

const enter = () => fireEvent.click(within(bar()).getByRole("button", { name: /Выбрать/ }));
const modeBar = () => screen.getByRole("toolbar", { name: "Режим выбора" });
const rowBox = (title: string) => screen.queryByRole("checkbox", { name: `Выбрать: ${title}` });

describe("Selection mode in an admin list (events)", () => {
  it("normal mode has no checkboxes, no counter and no bulk actions, only «Выбрать» and 50 / 100 / Все", async () => {
    renderPage();
    await screen.findByText("Событие 1");
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    expect(screen.queryByRole("toolbar", { name: "Режим выбора" })).toBeNull();
    expect(within(bar()).queryByText(/выбрано/)).toBeNull();
    expect(within(bar()).queryByRole("button", { name: /Удалить/ })).toBeNull();
    expect(within(bar()).getByRole("button", { name: /Выбрать/ })).toBeTruthy();
    expect(sizes()).toBeTruthy();
    // individual actions stay
    expect(screen.getAllByRole("button", { name: /Действия: Событие 1/ }).length).toBeGreaterThan(0);
  });

  it("«Выбрать» turns the mode on: checkboxes, counter, «Выбрать все»; 50 / 100 / Все is still there", async () => {
    renderPage();
    await screen.findByText("Событие 1");
    enter();
    expect(modeBar()).toBeTruthy();
    expect(rowBox("Событие 1")).toBeTruthy();
    expect(within(modeBar()).getByText("0 выбрано")).toBeTruthy();
    expect(within(modeBar()).getByRole("button", { name: "Выбрать все" })).toBeTruthy();
    expect(within(modeBar()).queryByRole("button", { name: /Удалить/ })).toBeNull();
    expect(sizes()).toBeTruthy();

    fireEvent.click(rowBox("Событие 1")!);
    fireEvent.click(rowBox("Событие 2")!);
    expect(within(modeBar()).getByText("2 выбрано")).toBeTruthy();
    expect(rowBox("Событие 1")!.closest(".is-selected")).toBeTruthy();

    fireEvent.click(within(modeBar()).getByRole("button", { name: "Снять выделение" }));
    expect(within(modeBar()).getByText("0 выбрано")).toBeTruthy();
    expect(rowBox("Событие 1")).toBeTruthy(); // still in the mode
  });

  it("«Отменить» clears the selection, hides the checkboxes and the panel; re-entering starts empty", async () => {
    renderPage();
    await screen.findByText("Событие 1");
    enter();
    fireEvent.click(rowBox("Событие 1")!);
    fireEvent.click(within(modeBar()).getByRole("button", { name: "Выйти из режима выбора" }));
    expect(screen.queryByRole("toolbar", { name: "Режим выбора" })).toBeNull();
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);

    enter();
    expect(within(modeBar()).getByText("0 выбрано")).toBeTruthy();
    expect((rowBox("Событие 1") as HTMLInputElement).checked).toBe(false);
  });

  it("Esc leaves the mode as well", async () => {
    renderPage();
    await screen.findByText("Событие 1");
    enter();
    fireEvent.click(rowBox("Событие 3")!);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("toolbar", { name: "Режим выбора" })).toBeNull();
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  });

  it("keeps the selection across pages and tells the page from all results", async () => {
    renderPage();
    await screen.findByText("Событие 1");
    enter();
    fireEvent.click(within(modeBar()).getByRole("button", { name: "Выбрать все" }));
    expect(within(modeBar()).getByText("50 выбрано")).toBeTruthy();
    expect(within(modeBar()).getByRole("button", { name: "Выбрать все 130" })).toBeTruthy();

    nextPage();
    await screen.findByText("Событие 51");
    expect(within(modeBar()).getByText("50 выбрано"));
    fireEvent.click(rowBox("Событие 51")!);
    expect(within(modeBar()).getByText("51 выбрано")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Назад/ }));
    await screen.findByText("Событие 1");
    expect((rowBox("Событие 1") as HTMLInputElement).checked).toBe(true);
  });

  it("a filter change clears the selection (nothing hidden stays selected) but keeps the mode", async () => {
    renderPage();
    await screen.findByText("Событие 1");
    enter();
    fireEvent.click(rowBox("Событие 1")!);
    fireEvent.click(within(screen.getByRole("group", { name: "Статус" })).getByRole("button", { name: "Черновики" }));
    await waitFor(() => expect(getEvents).toHaveBeenLastCalledWith(0, 50, undefined, "Draft"));
    expect(within(modeBar()).getByText("0 выбрано")).toBeTruthy();
    expect((rowBox("Событие 1") as HTMLInputElement).checked).toBe(false);
  });

  it("mixed selection: shows the composition by status and only the allowed actions, each with its count", async () => {
    // 1–2 черновики, 3–5 опубликованы (5 уже прошло), 6 завершено, 7 отменено, 8 в архиве
    const set = (i: number, status: AdminEventListDto["status"], endsAt?: string) => { ALL[i - 1] = { ...event(i), status, ...(endsAt ? { endsAt } : {}) }; };
    set(3, "Published"); set(4, "Published"); set(5, "Published", "2020-01-01T00:00:00Z"); set(6, "Completed"); set(7, "Cancelled"); set(8, "Archived");
    try {
      renderPage();
      await screen.findByText("Событие 1");
      enter();
      for (let i = 1; i <= 8; i++) fireEvent.click(rowBox(`Событие ${i}`)!);
      expect(within(modeBar()).getByText("8 выбрано")).toBeTruthy();
      const composition = within(modeBar()).getByLabelText("Состав выделения");
      for (const t of ["Черновики: 2", "Опубликованные: 3", "Завершённые: 1", "Отменённые: 1", "Архивные: 1"]) expect(within(composition).getByText(t)).toBeTruthy();

      fireEvent.click(within(modeBar()).getByRole("button", { name: /Статус/ }));
      expect(await screen.findByRole("menuitem", { name: "Опубликовать — 2" })).toBeTruthy();
      expect(screen.getByRole("menuitem", { name: "Завершить — 3" })).toBeTruthy();
      expect(screen.getByRole("menuitem", { name: "Отменить — 3" })).toBeTruthy();
      expect(screen.getByRole("menuitem", { name: "Вернуть в черновики — 3" })).toBeTruthy();
      fireEvent.keyDown(document.activeElement ?? document, { key: "Escape" });
      expect(within(modeBar()).getByRole("button", { name: /В архив — 2/ })).toBeTruthy();
      expect(within(modeBar()).getByRole("button", { name: /Восстановить — 1/ })).toBeTruthy();
      expect(within(modeBar()).getByRole("button", { name: /Удалить — 5/ })).toBeTruthy();

      // Only completed and cancelled: nothing to publish, complete or restore.
      fireEvent.click(within(modeBar()).getByRole("button", { name: "Снять выделение" }));
      fireEvent.click(rowBox("Событие 6")!);
      fireEvent.click(rowBox("Событие 7")!);
      await waitFor(() => expect(within(modeBar()).queryByRole("button", { name: /Статус/ })).toBeNull());
      expect(within(modeBar()).queryByRole("button", { name: /Восстановить/ })).toBeNull();
      expect(within(modeBar()).getByRole("button", { name: /В архив — 2/ })).toBeTruthy();
    } finally {
      for (let i = 0; i < 8; i++) ALL[i] = event(i + 1);
    }
  });

  it("applies an action only to the records it fits and says how many stay unchanged", async () => {
    const post = vi.spyOn(apiClient, "post").mockResolvedValue({ data: { done: 2, skipped: 0, reasons: [] } } as never);
    ALL[2] = { ...event(3), status: "Published", endsAt: "2020-01-01T00:00:00Z" };
    ALL[3] = { ...event(4), status: "Published", endsAt: "2020-01-01T00:00:00Z" };
    try {
      renderPage();
      await screen.findByText("Событие 1");
      enter();
      for (const i of [1, 2, 3, 4]) fireEvent.click(rowBox(`Событие ${i}`)!);
      fireEvent.click(within(modeBar()).getByRole("button", { name: /Статус/ }));
      fireEvent.click(await screen.findByRole("menuitem", { name: "Завершить — 2" }));
      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText(/Вы собираетесь завершить 2 опубликованных мероприятия\. Остальные 2 выбранные записи останутся без изменений\./)).toBeTruthy();
      expect(post).not.toHaveBeenCalled();
      fireEvent.click(within(dialog).getByRole("button", { name: "Завершить" }));
      expect(await screen.findByText("Завершено: 2. Остальные 2 не подходили и не изменены.")).toBeTruthy();
      expect(post).toHaveBeenCalledWith("/api/admin/bulk/events", { action: "complete", ids: ["e3", "e4"] });
    } finally {
      ALL[2] = event(3); ALL[3] = event(4);
    }
  });

  it("deletes only the selected events after a confirmation and leaves the mode", async () => {
    const post = vi.spyOn(apiClient, "post").mockResolvedValue({ data: { done: 2, skipped: 0, reasons: [] } } as never);
    renderPage();
    await screen.findByText("Событие 1");
    enter();
    fireEvent.click(rowBox("Событие 1")!);
    fireEvent.click(rowBox("Событие 4")!);
    fireEvent.click(within(modeBar()).getByRole("button", { name: /Удалить — 2/ }));

    const dialog = await screen.findByRole("dialog");
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Отмена" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(post).not.toHaveBeenCalled();

    fireEvent.click(within(modeBar()).getByRole("button", { name: /Удалить/ }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Удалить" }));
    expect(await screen.findByText("Удалено: 2")).toBeTruthy();
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith("/api/admin/bulk/events", { action: "delete", ids: ["e1", "e4"] });
    await waitFor(() => expect(screen.queryByRole("toolbar", { name: "Режим выбора" })).toBeNull());
  });

  it("changes the status of all filter results, without the records unticked by hand", async () => {
    const post = vi.spyOn(apiClient, "post").mockResolvedValue({ data: { done: 129, skipped: 0, reasons: [] } } as never);
    renderPage();
    await screen.findByText("Событие 1");
    enter();
    fireEvent.click(within(modeBar()).getByRole("button", { name: "Выбрать все" }));
    fireEvent.click(within(modeBar()).getByRole("button", { name: "Выбрать все 130" }));
    expect(within(modeBar()).getByText("Выбраны все: 130")).toBeTruthy();
    fireEvent.click(rowBox("Событие 2")!);
    expect(within(modeBar()).getByText("Выбраны все: 129")).toBeTruthy();

    fireEvent.click(within(modeBar()).getByRole("button", { name: /Статус/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Опубликовать — 129" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Вы собираетесь опубликовать 129 черновиков/)).toBeTruthy();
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
