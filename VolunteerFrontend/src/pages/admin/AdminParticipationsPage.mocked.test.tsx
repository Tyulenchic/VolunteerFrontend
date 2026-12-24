import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { adminApi } from "../../api/admin";
import { AxiosError, type AxiosResponse } from "axios";
import { apiClient } from "../../api/client";
import { ConfirmProvider } from "../../components/ui/ConfirmDialog";
import { NotificationProvider } from "../../context/NotificationContext";
import type { AdminParticipationDto } from "../../types/admin";
import { AdminParticipationsPage } from "./AdminParticipationsPage";

const USER = "33333333-3333-3333-3333-333333333333";

const application: AdminParticipationDto = {
  id: "p1", userId: USER, userName: "Ирина Петрова", userEmail: "irina@example.org", eventTitle: "Уборка набережной",
  createdAt: "2026-06-01T12:00:00Z", status: "Pending",
};

const renderPage = () => {
  vi.spyOn(adminApi, "getParticipations").mockResolvedValue({ Items: [application], Total: 1 } as never);
  render(
    <NotificationProvider><ConfirmProvider><MemoryRouter><AdminParticipationsPage /></MemoryRouter></ConfirmProvider></NotificationProvider>,
  );
};

beforeEach(() => { cleanup(); });
afterEach(() => { vi.restoreAllMocks(); });

describe("AdminParticipationsPage: approving several at once", () => {
  it("sends only the selected applications and says how many the server skipped and why", async () => {
    const post = vi.spyOn(apiClient, "post").mockResolvedValue({ data: { done: 0, skipped: 1, reasons: [{ id: "p1", reason: "Свободных мест нет" }] } } as never);
    renderPage();

    await screen.findByRole("link", { name: "Ирина Петрова" });
    expect(screen.queryByRole("checkbox", { name: "Выбрать: заявка Ирина Петрова" })).toBeNull();
    fireEvent.click(within(screen.getByRole("toolbar", { name: "Список" })).getByRole("button", { name: /Выбрать/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Выбрать: заявка Ирина Петрова" }));
    const bar = screen.getByRole("toolbar", { name: "Режим выбора" });
    expect(within(bar).getByText("1 выбрано")).toBeTruthy();
    fireEvent.click(within(bar).getByRole("button", { name: /Статус/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Одобрить" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Выбрано: 1 запись/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Одобрить" }));

    expect(await screen.findByText(/Готово: 0, пропущено: 1.*Свободных мест нет/)).toBeTruthy();
    expect(post).toHaveBeenCalledWith("/api/admin/bulk/participations", { action: "approve", ids: ["p1"] });
  });
});

describe("AdminParticipationsPage: volunteer profile", () => {
  it("links the volunteer's name and the profile button to the profile in a new tab", async () => {
    renderPage();

    const name = await screen.findByRole("link", { name: "Ирина Петрова" });
    expect(name.getAttribute("href")).toBe(`/users/${USER}`);
    expect(name.getAttribute("target")).toBe("_blank");
    const button = screen.getByRole("link", { name: "Профиль: Ирина Петрова" });
    expect(button.getAttribute("href")).toBe(`/users/${USER}`);
  });

  it("offers the profile while the administrator reviews the application", async () => {
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: /Одобрить/ }));

    const dialog = await screen.findByRole("dialog");
    const profile = within(dialog).getByRole("link", { name: /Открыть профиль волонтёра/ });
    expect(profile.getAttribute("href")).toBe(`/users/${USER}`);
    expect(profile.getAttribute("target")).toBe("_blank");
  });

  it("does not let a withdrawn application be selected: there is nothing to do with it", async () => {
    vi.spyOn(adminApi, "getParticipations").mockResolvedValue({ Items: [
      application, { ...application, id: "p2", userName: "Олег Сидоров", status: "Withdrawn" },
    ], Total: 2 } as never);
    render(<NotificationProvider><ConfirmProvider><MemoryRouter><AdminParticipationsPage /></MemoryRouter></ConfirmProvider></NotificationProvider>);
    await screen.findByRole("link", { name: "Олег Сидоров" });
    fireEvent.click(within(screen.getByRole("toolbar", { name: "Список" })).getByRole("button", { name: /Выбрать/ }));
    const locked = screen.getByRole("checkbox", { name: "Нельзя выбрать: заявка Олег Сидоров" }) as HTMLInputElement;
    expect(locked.disabled).toBe(true);
    const bar = screen.getByRole("toolbar", { name: "Режим выбора" });
    fireEvent.click(within(bar).getByRole("button", { name: "Выбрать все" }));
    expect(within(bar).getByText("1 выбрано")).toBeTruthy();
    expect(locked.checked).toBe(false);
  });
});

describe("AdminParticipationsPage: отказ при решении по заявке", () => {
  const decide = async (status: number) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(adminApi, "approveParticipation").mockRejectedValue(new AxiosError(String(status), "ERR", undefined, undefined, { status, data: { error: "Отказ сервера" } } as AxiosResponse));
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Одобрить/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "Ждём вас" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /Одобрить/ }));
    await screen.findByText(/Отказ сервера/);
  };

  it("400: окно и комментарий остаются", async () => {
    await decide(400);
    expect((screen.getByDisplayValue("Ждём вас") as HTMLTextAreaElement).maxLength).toBe(1000);
  });

  it("409: заявку уже рассмотрели, окно закрывается", async () => {
    await decide(409);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
