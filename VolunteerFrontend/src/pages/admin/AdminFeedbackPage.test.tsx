import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ConfirmProvider } from "../../components/ui/ConfirmDialog";
import { AdminFeedbackPage } from "./AdminFeedbackPage";
import { FakeServer } from "../../test/fakeServer";
import { PhpWorld, php500, phpUser } from "../../test/phpBackend";
import { renderRoutes } from "../../test/render";
import { feedbackApi } from "../../api/feedback";

/**
 * «Обращения» в админке против модели PHP FeedbackController/FeedbackService.
 * Без моков feedbackApi: проверяется экран администратора, «база» обращений и отправленные письма (SMTP-двойник).
 */

let server: FakeServer;
let world: PhpWorld;
const admin = phpUser(100, { role: "Admin", firstName: "Анна", lastName: "Админ" });

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  world = new PhpWorld(server);
  world.signIn(admin);
});

const openPage = () => renderRoutes([{ path: "/admin/feedback", element: <ConfirmProvider><AdminFeedbackPage /></ConfirmProvider> }], ["/admin/feedback"]);

describe("Счётчик обращений в меню", () => {
  it("открытие страницы обнуляет число в меню (на сервере), а точка у непрочитанного обращения остаётся", async () => {
    world.feedbackItem(1);
    world.feedbackItem(2, { name: "Пётр" });
    world.feedback[1].readBy.add(admin.id);
    expect((await feedbackApi.unreadCount()).unreadCount).toBe(1);

    openPage();
    fireEvent.click(await screen.findByRole("button", { name: "Все" }));

    expect(await screen.findByText("Не прочитано.")).toBeTruthy();
    expect(screen.getAllByText("Не прочитано.")).toHaveLength(1);
    await waitFor(async () => expect((await feedbackApi.unreadCount()).unreadCount).toBe(0));
    expect((await feedbackApi.unreadCount()).totalUnread).toBe(1);
  });

  it("открытое обращение становится прочитанным на сервере, отметка «Не прочитано.» пропадает", async () => {
    const f = world.feedbackItem(1);
    openPage();

    fireEvent.click(await screen.findByRole("button", { name: /Ольга/ }));

    await waitFor(() => expect(f.readBy.has(admin.id)).toBe(true));
    await waitFor(() => expect(screen.queryByText("Не прочитано.")).toBeNull());
  });
});

describe("Ответ на обращение", () => {
  const openReplyForm = async () => {
    fireEvent.click(await screen.findByRole("button", { name: /Ольга/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Ответить$/ }));
    return screen.getByLabelText(/Ответ/) as HTMLTextAreaElement;
  };

  it("письмо уходит на адрес автора, ответ появляется под обращением, форма закрывается", async () => {
    const f = world.feedbackItem(1);
    openPage();
    const field = await openReplyForm();
    expect(screen.getByText(/с адреса сайта на/).textContent).toContain("olga@example.org");

    fireEvent.change(field, { target: { value: "  Приходите в субботу  " } });
    fireEvent.click(screen.getByRole("button", { name: /Отправить ответ/ }));

    const sent = await screen.findByRole("list", { name: "Отправленные ответы" });
    expect(within(sent).getByText("Приходите в субботу")).toBeTruthy();
    expect(within(sent).getByText(/Анна Админ/)).toBeTruthy();
    expect(screen.queryByLabelText(/Ответ/)).toBeNull();
    expect(world.sentMail).toEqual([{ to: "olga@example.org", body: "Приходите в субботу" }]);
    expect(f.replies).toHaveLength(1);
  });

  it.each([["пустой", ""], ["одни пробелы", "   "], ["одна буква", "   я   "]])(
    "%s ответ не отправляется: подсказка на экране, писем нет", async (_n, text) => {
      const f = world.feedbackItem(1);
      openPage();
      const field = await openReplyForm();

      fireEvent.change(field, { target: { value: text } });
      fireEvent.click(screen.getByRole("button", { name: /Отправить ответ/ }));

      expect(screen.getByRole("alert").textContent).toContain("Напишите ответ");
      expect(world.sentMail).toEqual([]);
      expect(f.replies).toEqual([]);
    });

  it("двойная отправка формы: одно письмо, один ответ", async () => {
    const f = world.feedbackItem(1);
    openPage();
    const field = await openReplyForm();

    fireEvent.change(field, { target: { value: "Приходите в субботу" } });
    const form = field.closest("form") as HTMLFormElement;
    fireEvent.submit(form);
    fireEvent.submit(form);

    await screen.findByRole("list", { name: "Отправленные ответы" });
    expect(world.sentMail).toHaveLength(1);
    expect(f.replies).toHaveLength(1);
  });

  it("почта не ушла (503): ошибка на экране, текст сохранён, повтор отправляет одно письмо", async () => {
    const f = world.feedbackItem(1);
    world.mailDown = true;
    openPage();
    const field = await openReplyForm();

    fireEvent.change(field, { target: { value: "Приходите в субботу" } });
    fireEvent.click(screen.getByRole("button", { name: /Отправить ответ/ }));

    expect((await screen.findByRole("alert")).textContent).toBeTruthy();
    expect((screen.getByLabelText(/Ответ/) as HTMLTextAreaElement).value).toBe("Приходите в субботу");
    expect(f.replies).toEqual([]);

    world.mailDown = false;
    fireEvent.click(screen.getByRole("button", { name: /Отправить ответ/ }));
    await screen.findByRole("list", { name: "Отправленные ответы" });
    expect(world.sentMail).toHaveLength(1);
  });

  it("«Отмена» закрывает форму, ничего не отправлено", async () => {
    const f = world.feedbackItem(1);
    openPage();
    const field = await openReplyForm();
    fireEvent.change(field, { target: { value: "Черновик" } });

    fireEvent.click(screen.getByRole("button", { name: "Отмена" }));

    expect(screen.queryByLabelText(/Ответ/)).toBeNull();
    expect(screen.getByRole("button", { name: /^Ответить$/ })).toBeTruthy();
    expect(world.sentMail).toEqual([]);
    expect(f.replies).toEqual([]);
  });

  it("ранее отправленные ответы видны под обращением", async () => {
    const f = world.feedbackItem(1);
    f.readBy.add(admin.id);
    f.replies.push({ id: "0e000099-0000-4000-8000-000000000000", message: "Приходите в субботу", adminId: admin.id, adminName: "Анна Админ", createdAt: "2026-06-01T13:00:00Z" });
    openPage();
    fireEvent.click(await screen.findByRole("button", { name: "Все" }));

    fireEvent.click(await screen.findByRole("button", { name: /Ольга/ }));

    expect(within(screen.getByRole("list", { name: "Отправленные ответы" })).getByText("Приходите в субботу")).toBeTruthy();
  });
});

describe("Сбои загрузки", () => {
  it("500: ошибка загрузки с повтором, а не «Непрочитанных обращений нет»", async () => {
    world.feedbackItem(1);
    server.routes.set("GET /api/feedback", () => php500);
    openPage();

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByText(/обращений нет|Обращений пока нет/)).toBeNull();
  });

  it("пустой список — честное пустое состояние", async () => {
    openPage();
    expect(await screen.findByText("Непрочитанных обращений нет")).toBeTruthy();
  });
});
