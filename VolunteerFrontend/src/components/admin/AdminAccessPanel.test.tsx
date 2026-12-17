import { beforeEach, describe, expect, it } from "vitest";
import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AdminAccessPanel } from "./AdminAccessPanel";
import { NotificationProvider } from "../../context/NotificationContext";
import { FakeServer } from "../../test/fakeServer";
import { PhpWorld, php500, phpUser, type PhpUser } from "../../test/phpBackend";

/**
 * Права администратора (T7, бывший фейк в AdminAccess.test.tsx со spyOn(adminApi.setAdminSections)).
 * Запрос идёт через настоящий apiClient в модель PHP PUT /api/admin/users/{id}/admin-sections;
 * проверяется, что записано «в базе» (world.users), и что видит системный администратор на экране.
 */

let server: FakeServer;
let world: PhpWorld;
let sysAdmin: PhpUser;
let target: PhpUser;
const ROUTE = "PUT /api/admin/users/:userId/admin-sections";

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  world = new PhpWorld(server);
  sysAdmin = phpUser(100, { role: "Admin", adminSections: null });
  target = phpUser(2, { role: "Admin", adminSections: null });
  world.users = [target];
  world.signIn(sysAdmin);
});

/** Как на странице пользователя: после сохранения родитель кладёт ответ сервера в initial. */
function Host({ userId, start }: { userId: string; start: string[] | null }) {
  const [initial, setInitial] = useState(start);
  return (
    <NotificationProvider>
      <AdminAccessPanel userId={userId} initial={initial} onSaved={setInitial} />
      <output data-testid="saved">{initial === null ? "all" : initial.join(",") || "none"}</output>
    </NotificationProvider>
  );
}
const saveBtn = () => screen.getByRole("button", { name: "Сохранить права" }) as HTMLButtonElement;

describe("AdminAccessPanel против PHP admin-sections", () => {
  it("системный → администратор контента: в базе разделы в порядке меню, на экране подтверждение, кнопка снова неактивна", async () => {
    render(<Host userId={target.id} start={null} />);
    expect(saveBtn().disabled).toBe(true);

    fireEvent.click(screen.getByLabelText(/Администратор контента/));
    fireEvent.click(screen.getByLabelText(/^Новости/));
    fireEvent.click(screen.getByLabelText(/^Мероприятия/));
    fireEvent.click(saveBtn());

    expect(await screen.findByText("Права администратора контента сохранены")).toBeTruthy();
    expect(target.adminSections).toEqual(["events", "news"]);
    expect(screen.getByTestId("saved").textContent).toBe("events,news");
    await waitFor(() => expect(saveBtn().disabled).toBe(true));
  });

  it("администратор контента → системный: в базе null, на экране «полный доступ»", async () => {
    target.adminSections = ["news"];
    render(<Host userId={target.id} start={["news"]} />);
    expect((screen.getByLabelText(/^Новости/) as HTMLInputElement).checked).toBe(true);

    fireEvent.click(screen.getByLabelText(/Системный администратор/));
    fireEvent.click(saveBtn());

    expect(await screen.findByText("Администратор получил полный доступ")).toBeTruthy();
    expect(target.adminSections).toBeNull();
  });

  it("пустой список []: предупреждение на экране, в базе [] (не null — полный доступ не выдаётся)", async () => {
    target.adminSections = ["news"];
    render(<Host userId={target.id} start={["news"]} />);

    fireEvent.click(screen.getByLabelText(/^Новости/));
    expect(screen.getByText(/Ни один раздел не отмечен/)).toBeTruthy();
    fireEvent.click(saveBtn());

    expect(await screen.findByText("Права администратора контента сохранены")).toBeTruthy();
    expect(target.adminSections).toEqual([]);
    expect(screen.getByTestId("saved").textContent).toBe("none");
  });

  it("двойной клик по «Сохранить права»: на сервер уходит одно изменение, в журнале одна запись", async () => {
    render(<Host userId={target.id} start={null} />);
    fireEvent.click(screen.getByLabelText(/Администратор контента/));
    fireEvent.click(screen.getByLabelText(/^Заявки/));
    fireEvent.click(saveBtn());
    fireEvent.click(saveBtn());

    expect(await screen.findByText("Права администратора контента сохранены")).toBeTruthy();
    expect(target.adminSections).toEqual(["participations"]);
    expect(world.audit).toHaveLength(1);
  });

  it("500 от сервера: ошибка на экране, права в базе не изменились, выбор не потерян", async () => {
    server.routes.set(ROUTE, () => php500);
    render(<Host userId={target.id} start={null} />);
    fireEvent.click(screen.getByLabelText(/Администратор контента/));
    fireEvent.click(screen.getByLabelText(/^Новости/));
    fireEvent.click(saveBtn());

    expect((await screen.findByRole("alert")).textContent).toContain("Сервер временно недоступен");
    expect(target.adminSections).toBeNull();
    expect((screen.getByLabelText(/^Новости/) as HTMLInputElement).checked).toBe(true);
    expect(saveBtn().disabled).toBe(false);
  });

  it("таймаут: ошибка на экране, в базе ничего не поменялось", async () => {
    server.routes.set(ROUTE, () => "timeout");
    render(<Host userId={target.id} start={null} />);
    fireEvent.click(screen.getByLabelText(/Администратор контента/));
    fireEvent.click(saveBtn());

    expect((await screen.findByRole("alert")).textContent).toMatch(/\S/);
    expect(target.adminSections).toBeNull();
    expect(screen.queryByText("Права администратора контента сохранены")).toBeNull();
  });

  it("действует администратор контента (не системный): 403, на экране «нет прав», в базе без изменений", async () => {
    world.signIn(phpUser(101, { role: "Admin", adminSections: ["users"] }));
    render(<Host userId={target.id} start={null} />);
    fireEvent.click(screen.getByLabelText(/Администратор контента/));
    fireEvent.click(saveBtn());

    expect((await screen.findByRole("alert")).textContent).toBe("У вас нет прав на это действие.");
    expect(target.adminSections).toBeNull();
  });

  it("чужой/несуществующий ID: 404, на экране «Запись не найдена»", async () => {
    render(<Host userId="0a000000-0000-4000-8000-00000000dead" start={null} />);
    fireEvent.click(screen.getByLabelText(/Администратор контента/));
    fireEvent.click(saveBtn());

    expect((await screen.findByRole("alert")).textContent).toContain("Запись не найдена");
  });

  it("цель — волонтёр, а не администратор: сервер отказывает, роль волонтёра в базе не трогается", async () => {
    const vol = phpUser(3, { role: "Volunteer" });
    world.users.push(vol);
    render(<Host userId={vol.id} start={null} />);
    fireEvent.click(screen.getByLabelText(/Администратор контента/));
    fireEvent.click(saveBtn());

    expect((await screen.findByRole("alert")).textContent).toMatch(/\S/);
    expect(vol.adminSections).toBeNull();
    expect(world.audit).toHaveLength(0);
  });
});
