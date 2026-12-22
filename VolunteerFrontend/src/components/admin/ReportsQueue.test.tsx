import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { ReportsQueue } from "./ReportsQueue";
import { FakeServer } from "../../test/fakeServer";
import { PhpWorld, php500, phpUser } from "../../test/phpBackend";
import { renderRoutes } from "../../test/render";

/**
 * Очередь жалоб против модели PHP /api/admin/moderation/reports (ModerationService::resolveReport, ContentReport::close).
 * Без моков reportsApi: проверяется экран модератора и запись жалобы «в базе».
 */

let server: FakeServer;
let world: PhpWorld;
const moderator = phpUser(100, { role: "Admin" });
const ivan = phpUser(2, { firstName: "Иван", lastName: "Петров" });

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  world = new PhpWorld(server);
  world.signIn(moderator);
});

const openQueue = () => renderRoutes([{ path: "/", element: <ReportsQueue /> }]);

describe("ReportsQueue", () => {
  it("показывает открытую жалобу: на кого, причину и комментарий", async () => {
    world.report(1, ivan, { comment: "грубое имя" });
    openQueue();

    expect(await screen.findByText("Иван Петров")).toBeTruthy();
    expect(screen.getByText("Недопустимое имя")).toBeTruthy();
    expect(screen.getByText("«грубое имя»")).toBeTruthy();
  });

  it("мера «Заблокировать» с заметкой: пользователь заблокирован, жалоба закрыта, очередь пуста", async () => {
    const r = world.report(1, ivan);
    openQueue();

    fireEvent.click(await screen.findByRole("button", { name: /Рассмотреть/ }));
    fireEvent.click(screen.getByRole("radio", { name: /Заблокировать/ }));
    fireEvent.change(screen.getByLabelText(/Заметка модератора/), { target: { value: "  спам  " } });
    fireEvent.click(screen.getByRole("button", { name: "Применить меру и закрыть" }));

    expect(await screen.findByText("Открытых жалоб нет")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(r).toMatchObject({ status: "Resolved", resolution: "BlockUser", resolutionNote: "спам" });
    expect(world.account(ivan.id).isActive).toBe(false);
  });

  it("«Закрыть без мер» без заметки: жалоба отклонена, заметка пустая, пользователь не тронут", async () => {
    const r = world.report(1, ivan);
    openQueue();

    fireEvent.click(await screen.findByRole("button", { name: /Рассмотреть/ }));
    fireEvent.click(screen.getByRole("button", { name: "Закрыть без мер" }));

    expect(await screen.findByText("Открытых жалоб нет")).toBeTruthy();
    expect(r).toMatchObject({ status: "Dismissed", resolution: "Dismiss", resolutionNote: null });
    expect(world.account(ivan.id).isActive).toBe(true);
  });

  it("мера неприменима (у пользователя нет аватара): диалог остаётся, причина сервера видна, жалоба открыта", async () => {
    const r = world.report(1, ivan);
    openQueue();

    fireEvent.click(await screen.findByRole("button", { name: /Рассмотреть/ }));
    fireEvent.click(screen.getByRole("radio", { name: /Удалить фото/ }));
    fireEvent.click(screen.getByRole("button", { name: "Применить меру и закрыть" }));

    expect((await screen.findByRole("alert")).textContent).toMatch(/нет аватара/);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(r.status).toBe("Open");
  });

  it("двойной клик по «Применить меру»: жалоба закрыта один раз, второй запрос не превращается в ошибку на экране", async () => {
    const r = world.report(1, ivan);
    openQueue();

    fireEvent.click(await screen.findByRole("button", { name: /Рассмотреть/ }));
    fireEvent.click(screen.getByRole("radio", { name: /Заблокировать/ }));
    const apply = screen.getByRole("button", { name: "Применить меру и закрыть" });
    fireEvent.click(apply);
    fireEvent.click(apply);

    expect(await screen.findByText("Открытых жалоб нет")).toBeTruthy();
    expect(r.status).toBe("Resolved");
    expect(screen.queryByText(/уже рассмотрена/)).toBeNull();
  });

  it("пустая очередь — честное пустое состояние", async () => {
    openQueue();
    expect(await screen.findByText("Открытых жалоб нет")).toBeTruthy();
  });

  it("500 при загрузке очереди: ошибка загрузки, а не «Открытых жалоб нет»", async () => {
    world.report(1, ivan);
    server.routes.set("GET /api/admin/moderation/reports", () => php500);
    openQueue();

    await waitFor(() => expect(server.requestLog).toContain("GET /api/admin/moderation/reports"));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Сервер временно недоступен|Не удалось загрузить/);
    expect(screen.getByRole("button", { name: "Повторить" })).toBeTruthy();
    expect(screen.queryByText("Открытых жалоб нет"), "сбой сервера показан как пустая очередь").toBeNull();
  });

  it("403 (нет раздела «Модерация»): ошибка, жалобы не показаны", async () => {
    world.report(1, ivan);
    moderator.adminSections = ["news"];
    try {
      openQueue();
      expect(await screen.findByText(/Не удалось загрузить|нет прав|Недостаточно прав/)).toBeTruthy();
      expect(screen.queryByText("Иван Петров")).toBeNull();
      expect(screen.queryByText("Открытых жалоб нет")).toBeNull();
    } finally {
      moderator.adminSections = null;
    }
  });
});
