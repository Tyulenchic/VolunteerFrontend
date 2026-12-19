import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { FakeServer } from "../../test/fakeServer";
import { renderRoutes } from "../../test/render";
import { RegisterPage } from "./RegisterPage";

/**
 * Реестр FE-23: доступность формы регистрации (то, что слышит программа чтения с экрана и что подставляет браузер).
 * DoD: подписи связаны с полями (htmlFor/id), ошибка поля связана с ним (aria-invalid + aria-describedby),
 * autoComplete для почты и имени, «политика конфиденциальности» — ссылка, а не span.
 * Контроль: поле пароля уже имеет autoComplete="new-password".
 */

beforeEach(() => { cleanup(); localStorage.clear(); new FakeServer(); });
const open = () => renderRoutes([{ path: "/register", element: <RegisterPage /> }], ["/register"]);

describe("FE-23: форма регистрации для программ чтения с экрана", () => {
  it("контроль: у паролей есть autoComplete=new-password", () => {
    open();
    expect(screen.getAllByPlaceholderText("••••••••").map(i => i.getAttribute("autocomplete"))).toEqual(["new-password", "new-password"]);
  });

  for (const label of [/^Имя/, /^Фамилия/, /^Email/, /^Пароль/, /^Повтор пароля/]) {
    it(`поле «${label.source.slice(1)}» находится по своей подписи`, () => {
      open();
      expect(() => screen.getByLabelText(label), "подпись не связана с полем").not.toThrow();
    });
  }

  it("почта и имя подсказываются браузером (autoComplete)", () => {
    open();
    expect(screen.getByPlaceholderText("your@email.com").getAttribute("autocomplete")).toBe("email");
    expect(screen.getByPlaceholderText("Иван").getAttribute("autocomplete")).toBe("given-name");
    expect(screen.getByPlaceholderText("Иванов").getAttribute("autocomplete")).toBe("family-name");
  });

  it("ошибка поля связана с ним: aria-invalid и aria-describedby на текст ошибки", () => {
    open();
    fireEvent.change(screen.getByPlaceholderText("your@email.com"), { target: { value: "new.user@example.test" } });
    const [password, confirm] = screen.getAllByPlaceholderText("••••••••");
    fireEvent.change(password, { target: { value: "Passw0rd-123" } });
    fireEvent.change(confirm, { target: { value: "Другой-123" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Создать аккаунт" }));

    expect(screen.getByText(/не совпадают/i), "ошибка показана на экране").toBeTruthy();
    expect(confirm.getAttribute("aria-invalid")).toBe("true");
    const describedBy = confirm.getAttribute("aria-describedby") ?? "";
    const message = describedBy.split(/\s+/).map(id => document.getElementById(id)?.textContent ?? "").join(" ");
    expect(message, "текст ошибки, который прочитает программа").toMatch(/\S/);
  });

  it("«политика конфиденциальности» — ссылка", () => {
    open();
    expect(screen.getByRole("link", { name: /политик/i })).toBeTruthy();
  });
});
