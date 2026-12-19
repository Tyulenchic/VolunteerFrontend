import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NotificationProvider } from "../../context/NotificationContext";
import { FakeServer } from "../../test/fakeServer";
import { PhpWorld, php500, phpError, phpUser } from "../../test/phpBackend";
import { ReportUserButton } from "./ReportUserDialog";

/**
 * Жалоба на профиль. Сервер — модель PHP UserController::report + ModerationService::reportUser:
 * причина обязательна (enum ReportReason), повторная жалоба при открытой — 400, дневной лимит — 429; успех — 204.
 * Проверяется «база» жалоб и то, что видит пользователь; API-модуль не подменяется.
 */

const REASONS = ["InappropriateName", "InappropriateAvatar", "InappropriateBio", "Impersonation", "Other"];
const me = phpUser(1);
const target = phpUser(2, { firstName: "Иван", lastName: "Петров" });
const MAX_PER_DAY = 3;

let server: FakeServer;
let reports: { reporterId: string; targetId: string; reason: string; comment: string | null; open: boolean }[];

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  const world = new PhpWorld(server);
  world.users = [target];
  world.signIn(me);
  reports = [];
  server.routes.set("POST /api/users/:id/report", ({ authorization, path, body }) => {
    if (authorization !== `Bearer ${server.validAccess}`) return phpError(401, "Требуется вход в систему.", "Unauthorized");
    const { reason, comment } = (body ?? {}) as { reason?: unknown; comment?: unknown };
    if (typeof reason !== "string" || !REASONS.includes(reason)) {
      return { status: 400, data: { message: "Validation failed", errors: { Reason: ["Поле обязательно для заполнения."] } } };
    }
    if (![me.id, target.id].includes(path.id)) return phpError(404, "Пользователь не найден.", "UserNotFound");
    if (reports.length >= MAX_PER_DAY) return phpError(429, "Слишком много неудачных попыток. Повторите позже.", "TooManyAttempts");
    if (reports.some(r => r.targetId === path.id && r.open)) {
      return phpError(400, "Вы уже подали жалобу на этого пользователя, она ещё рассматривается.", "Domain");
    }
    reports.push({ reporterId: me.id, targetId: path.id, reason, comment: typeof comment === "string" ? comment : null, open: true });
    return { status: 204 };
  });
});

const renderButton = (userId = target.id) => render(
  <NotificationProvider><ReportUserButton userId={userId} userName="Иван Петров" /></NotificationProvider>,
);
const send = (reason: string) => {
  fireEvent.click(screen.getByRole("button", { name: /Пожаловаться/ }));
  fireEvent.click(screen.getByRole("radio", { name: reason }));
  fireEvent.click(screen.getByRole("button", { name: "Отправить жалобу" }));
};

describe("ReportUserButton", () => {
  it("requires a reason before sending and stores the trimmed comment", async () => {
    renderButton();

    fireEvent.click(screen.getByRole("button", { name: /Пожаловаться/ }));
    const submit = screen.getByRole("button", { name: "Отправить жалобу" }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);

    fireEvent.click(screen.getByRole("radio", { name: "Выдаёт себя за другого" }));
    fireEvent.change(screen.getByLabelText(/Пояснение/), { target: { value: "  это не он  " } });
    fireEvent.click(submit);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(reports).toEqual([{ reporterId: me.id, targetId: target.id, reason: "Impersonation", comment: "это не он", open: true }]);
  });

  it("shows why a duplicate report was refused, keeps the dialog open and stores nothing new", async () => {
    reports.push({ reporterId: me.id, targetId: target.id, reason: "Other", comment: null, open: true });
    renderButton();
    send("Другое");

    expect((await screen.findByRole("alert")).textContent).toContain("уже подали жалобу");
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(reports).toHaveLength(1);
  });

  it("explains the daily limit in plain words", async () => {
    const other = phpUser(3);
    for (let i = 0; i < MAX_PER_DAY; i++) reports.push({ reporterId: me.id, targetId: other.id, reason: "Other", comment: null, open: false });
    renderButton();
    send("Другое");

    expect((await screen.findByRole("alert")).textContent).toMatch(/Слишком много попыток/);
    expect(reports.filter(r => r.targetId === target.id)).toHaveLength(0);
  });

  it("double click on send files one report", async () => {
    renderButton();
    fireEvent.click(screen.getByRole("button", { name: /Пожаловаться/ }));
    fireEvent.click(screen.getByRole("radio", { name: "Другое" }));
    const submit = screen.getByRole("button", { name: "Отправить жалобу" });
    fireEvent.click(submit);
    fireEvent.click(submit);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(reports).toHaveLength(1);
    expect(screen.queryByText(/уже подали жалобу/)).toBeNull();
  });

  it("server failure (500): the dialog stays open with an error, nothing is stored", async () => {
    server.routes.set("POST /api/users/:id/report", () => php500);
    renderButton();
    send("Другое");

    expect((await screen.findByRole("alert")).textContent).toMatch(/Сервер временно недоступен/);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(reports).toHaveLength(0);
  });
});
