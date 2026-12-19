import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NotificationProvider } from "../../context/NotificationContext";
import { FakeServer } from "../../test/fakeServer";
import { PhpWorld, php403, php500, phpError, phpUser } from "../../test/phpBackend";
import { ConfirmProvider } from "../ui/ConfirmDialog";
import { AccountRecoveryPanel } from "./AccountRecoveryPanel";

/**
 * Восстановление доступа по обращению. Сервер — модель PHP AdminController::sendPasswordReset / changeEmail
 * + AdminUserService: основание обязательно; заблокированному ссылку не шлём (400); чужой занятый email — 400;
 * email приводится к нижнему регистру; успех — 204. Проверяется «база» и то, что видит администратор.
 */

const admin = phpUser(100, { role: "Admin" });
const anna = phpUser(1, { email: "anna@example.org" });
const other = phpUser(2, { email: "taken@example.org" });

let server: FakeServer;
let db: { users: { id: string; email: string; isActive: boolean }[]; resets: string[]; audit: string[] };

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  new PhpWorld(server).signIn(admin);
  db = {
    users: [{ id: anna.id, email: anna.email, isActive: true }, { id: other.id, email: other.email, isActive: true }],
    resets: [], audit: [],
  };
  const authorized = (a?: string) => a === `Bearer ${server.validAccess}`;
  const reasonError = { status: 400, data: { message: "Validation failed", errors: { Reason: ["Поле обязательно для заполнения."] } } };
  server.routes.set("POST /api/admin/users/:id/send-password-reset", ({ authorization, path, body }) => {
    if (!authorized(authorization)) return phpError(401, "Требуется вход в систему.", "Unauthorized");
    const reason = String((body as { reason?: unknown })?.reason ?? "").trim();
    if (!reason) return reasonError;
    const user = db.users.find(u => u.id === path.id);
    if (!user) return phpError(404, "Пользователь не найден.", "UserNotFound");
    if (!user.isActive) return phpError(400, "Пользователь заблокирован: сначала разблокируйте его, иначе войти он всё равно не сможет.", "Domain");
    db.resets.push(user.email);
    db.audit.push(`reset ${user.id}: ${reason}`);
    return { status: 204 };
  });
  server.routes.set("POST /api/admin/users/:id/change-email", ({ authorization, path, body }) => {
    if (!authorized(authorization)) return phpError(401, "Требуется вход в систему.", "Unauthorized");
    const { newEmail, reason } = (body ?? {}) as { newEmail?: string; reason?: string };
    if (!String(reason ?? "").trim()) return reasonError;
    const email = String(newEmail ?? "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { status: 400, data: { message: "Validation failed", errors: { NewEmail: ["Некорректный email."] } } };
    const user = db.users.find(u => u.id === path.id);
    if (!user) return phpError(404, "Пользователь не найден.", "UserNotFound");
    if (db.users.some(u => u.email === email && u.id !== user.id)) return phpError(400, "Этот email уже занят другим аккаунтом.", "Domain");
    db.audit.push(`email ${user.email} → ${email}: ${String(reason).trim()}`);
    user.email = email;
    return { status: 204 };
  });
});

let doneCalls = 0;
const renderPanel = (isActive = true) => {
  doneCalls = 0;
  return render(
    <NotificationProvider>
      <ConfirmProvider>
        <AccountRecoveryPanel userId={anna.id} email="anna@example.org" isActive={isActive} onDone={() => { doneCalls++; }} />
      </ConfirmProvider>
    </NotificationProvider>,
  );
};
const reason = () => screen.getByLabelText(/Основание/) as HTMLTextAreaElement;
const sentRequests = (part: string) => server.requestLog.filter(r => r.includes(part)).length;

describe("AccountRecoveryPanel", () => {
  it("sends a reset link only with a reason and only once on a double click", async () => {
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: /Ссылка для сброса пароля/ }));
    fireEvent.click(screen.getByRole("button", { name: "Отправить ссылку" }));
    expect(screen.getByRole("alert").textContent).toContain("Укажите основание");
    expect(sentRequests("send-password-reset")).toBe(0);

    fireEvent.change(reason(), { target: { value: "  Письмо от 15.11  " } });
    const submit = screen.getByRole("button", { name: "Отправить ссылку" });
    fireEvent.click(submit);
    fireEvent.click(submit);

    await waitFor(() => expect(screen.queryByRole("button", { name: "Отправить ссылку" })).toBeNull());
    expect(db.resets).toEqual(["anna@example.org"]);
    expect(db.audit).toEqual([`reset ${anna.id}: Письмо от 15.11`]);
  });

  it("does not offer a reset link to a blocked user", () => {
    renderPanel(false);

    expect((screen.getByRole("button", { name: /Ссылка для сброса пароля/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/после разблокировки/)).toBeTruthy();
  });

  it("server refuses the reset (500 / 403): the reason is shown, nothing is sent", async () => {
    for (const fault of [php500, php403]) {
      cleanup();
      server.routes.set("POST /api/admin/users/:id/send-password-reset", () => fault);
      renderPanel();
      fireEvent.click(screen.getByRole("button", { name: /Ссылка для сброса пароля/ }));
      fireEvent.change(reason(), { target: { value: "Звонок" } });
      fireEvent.click(screen.getByRole("button", { name: "Отправить ссылку" }));

      expect(await screen.findByText(/Сервер временно недоступен|нет прав/i)).toBeTruthy();
      expect(screen.getByRole("button", { name: "Отправить ссылку" })).toBeTruthy();
    }
    expect(db.resets).toEqual([]);
  });

  it("changes the email after confirmation, lower-cased, and shows the server's refusal for a taken address", async () => {
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: /Сменить email/ }));
    const email = screen.getByLabelText("Новый email");
    fireEvent.change(email, { target: { value: "ANNA@example.org" } });
    fireEvent.change(reason(), { target: { value: "Нет доступа к ящику" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Сменить email" }).at(-1)!);
    expect(screen.getByRole("alert").textContent).toContain("текущий email");

    const submitAndConfirm = async (value: string, shown: string) => {
      fireEvent.change(email, { target: { value } });
      fireEvent.click(screen.getAllByRole("button", { name: "Сменить email" }).at(-1)!);
      const dialog = await screen.findByRole("dialog");
      expect(dialog.textContent).toContain(`anna@example.org → ${shown}`);
      fireEvent.click(within(dialog).getByRole("button", { name: "Сменить email" }));
    };

    await submitAndConfirm(" Taken@Example.org ", "taken@example.org");
    expect(await screen.findByText("Этот email уже занят другим аккаунтом.")).toBeTruthy();
    expect(doneCalls).toBe(0);
    expect(db.users.find(u => u.id === anna.id)!.email).toBe("anna@example.org");

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await submitAndConfirm(" New@Example.org ", "new@example.org");
    await waitFor(() => expect(doneCalls).toBe(1));
    expect(db.users.find(u => u.id === anna.id)!.email).toBe("new@example.org");
    expect(db.audit).toEqual(["email anna@example.org → new@example.org: Нет доступа к ящику"]);
  });
});
