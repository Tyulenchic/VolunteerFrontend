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

it("UX-01: сбой повторного чтения после сохранения не убирает редактор и правки в других блоках", async () => {
  const app = signedInPage();
  app.route("GET /api/site-content", ok([{ key: entry.key, value: STORED, updatedAt: "2026-12-21T10:00:00Z" }]));
  app.route("PUT /api/admin/site-content/:key", ok({}));
  app.show("Admin", page);
  const field = within(await card()).getByDisplayValue(STORED);
  app.route("GET /api/site-content", php500);
  fireEvent.change(field, { target: { value: "Новый текст" } });
  fireEvent.click(within(await card()).getByRole("button", { name: "Сохранить" }));
  await settle();

  expect(within(await card()).getByDisplayValue("Новый текст")).toBeTruthy();
});
