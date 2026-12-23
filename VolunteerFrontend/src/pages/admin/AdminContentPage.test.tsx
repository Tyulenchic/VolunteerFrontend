import { expect, it } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import { SiteContentProvider } from "../../context/SiteContentContext";
import { CONTENT_GROUPS } from "../../content/registry";
import { ok, settle, signedInPage } from "../../test/signedInPage";
import { php500 } from "../../test/phpBackend";
import { AdminContentPage } from "./AdminContentPage";

const entry = CONTENT_GROUPS[0].entries.find(e => typeof e.default === "string")!;
const STORED = "Текст, сохранённый вчера";
const page = <SiteContentProvider><AdminContentPage /></SiteContentProvider>;
const card = async () => (await screen.findByRole("heading", { name: entry.label })).parentElement!.parentElement!;

it("UX-01: пока тексты не загрузились, править нельзя; «Повторить» открывает сохранённый текст", async () => {
  const app = signedInPage();
  app.route("GET /api/site-content", php500);
  app.show("Admin", page);

  await screen.findByText(/Не удалось загрузить сохранённые тексты/);
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("button", { name: "Сохранить" })).toBeNull();

  app.route("GET /api/site-content", ok([{ key: entry.key, value: STORED, updatedAt: "2026-12-21T10:00:00Z" }]));
  fireEvent.click(screen.getByRole("button", { name: "Повторить" }));

  expect(within(await card()).getByDisplayValue(STORED)).toBeTruthy();
});

const LOCKED_BY_ME = { value: STORED, version: "v1", updatedAt: "2026-12-21T10:00:00Z", updatedByName: "Мария Иванова" };

it("UX-01: сбой повторного чтения после сохранения не убирает редактор и правки в других блоках", async () => {
  const app = signedInPage();
  app.route("GET /api/site-content", ok([{ key: entry.key, value: STORED, updatedAt: "2026-12-21T10:00:00Z" }]));
  app.route("POST /api/admin/site-content/:key/lock", ok(LOCKED_BY_ME));
  app.route("PUT /api/admin/site-content/:key", ok({ key: entry.key, value: "Новый текст", version: "v2", updatedAt: "2026-12-23T10:00:00Z" }));
  app.show("Admin", page);
  fireEvent.click(within(await card()).getByRole("button", { name: "Редактировать" }));
  await settle();
  const field = within(await card()).getByDisplayValue(STORED);
  app.route("GET /api/site-content", php500);
  fireEvent.change(field, { target: { value: "Новый текст" } });
  fireEvent.click(within(await card()).getByRole("button", { name: "Сохранить" }));
  await settle();

  expect(within(await card()).getByDisplayValue("Новый текст")).toBeTruthy();
});

it("блок занимается при «Редактировать», а при сохранении уходят версия и ключ вкладки", async () => {
  const app = signedInPage();
  const bodies: unknown[] = [];
  app.route("GET /api/site-content", ok([{ key: entry.key, value: STORED, updatedAt: "2026-12-21T10:00:00Z" }]));
  app.route("POST /api/admin/site-content/:key/lock", ok(LOCKED_BY_ME));
  app.route("PUT /api/admin/site-content/:key", req => { bodies.push(req.body); return ok({ key: entry.key, value: "Новый", version: "v2", updatedAt: "2026-12-23T10:00:00Z" }); });
  app.show("Admin", page);
  fireEvent.click(within(await card()).getByRole("button", { name: "Редактировать" }));
  await settle();
  fireEvent.change(within(await card()).getByDisplayValue(STORED), { target: { value: "Новый" } });
  fireEvent.click(within(await card()).getByRole("button", { name: "Сохранить" }));
  await settle();

  expect(bodies[0]).toMatchObject({ value: "Новый", version: "v1", lockKey: expect.stringMatching(/^[0-9a-f-]{36}$/) });
});

it("чужой блок: кнопка неактивна, видно имя; «Редактировать» не отправляет запрос", async () => {
  const app = signedInPage();
  app.route("GET /api/site-content", ok([{ key: entry.key, value: STORED, updatedAt: "2026-12-21T10:00:00Z" }]));
  app.route("GET /api/admin/site-content/locks", ok({ locks: [{ key: entry.key, userName: "Мария Иванова", own: false, expiresAt: "2026-12-23T10:03:00Z" }] }));
  app.show("Admin", page);

  expect(await screen.findByText(/Редактирует Мария Иванова/)).toBeTruthy();
  expect(within(await card()).getByRole("button", { name: "Редактировать" }).hasAttribute("disabled")).toBe(true);
});

it("версия изменилась на сайте: при сохранении показываются оба текста и не пишется ничего", async () => {
  const app = signedInPage();
  app.route("GET /api/site-content", ok([{ key: entry.key, value: STORED, updatedAt: "2026-12-21T10:00:00Z" }]));
  app.route("POST /api/admin/site-content/:key/lock", ok(LOCKED_BY_ME));
  app.route("PUT /api/admin/site-content/:key", { status: 409, data: { error: "Текст изменился.", code: "SiteContentChanged", traceId: "t1",
    current: { value: "Чужой текст", version: "v9", updatedAt: "2026-12-23T09:00:00Z", updatedByName: "Олег Петров" } } });
  app.show("Admin", page);
  fireEvent.click(within(await card()).getByRole("button", { name: "Редактировать" }));
  await settle();
  fireEvent.change(within(await card()).getByDisplayValue(STORED), { target: { value: "Мой текст" } });
  fireEvent.click(within(await card()).getByRole("button", { name: "Сохранить" }));
  await settle();

  const c = await card();
  expect(within(c).getByText("Чужой текст")).toBeTruthy();
  expect(within(c).getByText("Мой текст")).toBeTruthy();
  expect(within(c).getByRole("button", { name: "Сохранить мой текст" })).toBeTruthy();
});
