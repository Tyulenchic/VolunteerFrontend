import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { NotificationProvider, useNotification } from "./NotificationContext";

const Notify = () => { const { notify } = useNotification(); return <><button onClick={() => notify("Сохранено")}>Показать</button><button onClick={() => notify("Сбой", "error")}>Сломать</button></>; };

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it("уведомление исчезает само через 3,5 секунды", () => {
  render(<NotificationProvider><Notify /></NotificationProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Показать" }));
  expect(screen.getByText("Сохранено")).toBeTruthy();
  act(() => { vi.advanceTimersByTime(3500); });
  expect(screen.queryByText("Сохранено")).toBeNull();
});

it("PROC-8: после закрытия страницы таймеров уведомлений не остаётся", () => {
  const { unmount } = render(<NotificationProvider><Notify /></NotificationProvider>);
  const before = vi.getTimerCount();
  fireEvent.click(screen.getByRole("button", { name: "Показать" }));
  fireEvent.click(screen.getByRole("button", { name: "Показать" }));
  expect(vi.getTimerCount()).toBeGreaterThanOrEqual(before + 2);
  unmount();
  expect(vi.getTimerCount()).toBeLessThanOrEqual(before);
});

it("UX-18: ошибка объявляется сразу, висит дольше обычного сообщения и закрывается кнопкой", () => {
  render(<NotificationProvider><Notify /></NotificationProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Сломать" }));
  act(() => { vi.advanceTimersByTime(9000); });
  expect(screen.getByRole("alert").textContent).toBe("Сбой");
  fireEvent.click(screen.getByRole("button", { name: "Скрыть сообщение" }));
  expect(screen.queryByRole("alert")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Сломать" }));
  act(() => { vi.advanceTimersByTime(10_000); });
  expect(screen.queryByRole("alert")).toBeNull();
});
