import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AuthProvider } from "../../context/AuthContext";
import { NotificationProvider } from "../../context/NotificationContext";
import { FakeServer } from "../../test/fakeServer";
import { PhpWorld, php403, php500, phpError, phpUser, type PhpUser } from "../../test/phpBackend";
import type { OrganizationDetails } from "../../types/organization";
import { OrganizationForm } from "./OrganizationForm";

/**
 * Форма организации. Роль приходит с сервера (GET /api/users/me), API-модули и AuthContext не подменяются.
 * Сервер — модель PHP OrganizationsController: создание — только администратор (201), изменение — администратор
 * или организатор своей организации (200); свои направления: GET список, POST только администратор,
 * название нормализуется (пробелы), повтор — 409 «Категория «…» уже есть в списке.».
 */

const admin = phpUser(100, { role: "Admin" });
const organizer = phpUser(5, { role: "Organizer" });
let server: FakeServer;
let world: PhpWorld;
let db: { orgs: Record<string, unknown>[]; categories: { code: string; name: string }[]; orgOrganizers: Record<string, string[]> };

const ORG_ID = "0f000001-0000-4000-8000-000000000001";
const details = (id: string, body: Record<string, unknown>): OrganizationDetails => ({
  id, name: String(body.name), shortName: (body.shortName as string) ?? null, level: (body.level as OrganizationDetails["level"]) ?? "Local",
  categories: (body.categories as OrganizationDetails["categories"]) ?? [],
  customCategories: db.categories.filter(c => ((body.customCategories as string[]) ?? []).includes(c.code)),
  contactPhone: (body.contactPhone as string) ?? null, movements: [], description: String(body.description), city: (body.city as string) ?? null,
  contactEmail: null, website: null, address: (body.address as string) ?? null, facebookUrl: (body.facebookUrl as string) ?? null,
  telegramUrl: (body.telegramUrl as string) ?? null, instagramUrl: (body.instagramUrl as string) ?? null, vkUrl: (body.vkUrl as string) ?? null,
  joinFormUrl: (body.joinFormUrl as string) ?? null, logoUrl: null, logoThumbnailUrl: null, logoCrop: null, coverUrl: null, coverCrop: null,
  volunteerCount: 0, organizerCount: 1, publishedEventsCount: 0, isActive: true, createdAt: "2026-06-01T12:00:00Z",
  myRole: null, hasPendingApplication: false, canManage: true, canApply: false, cannotApplyReason: null,
});

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  world = new PhpWorld(server);
  db = { orgs: [], categories: [], orgOrganizers: { [ORG_ID]: [organizer.id] } };
  const me = (a?: string): PhpUser | null => (a === `Bearer ${server.validAccess}` ? world.users.find(u => u.id === world.sessionUserId) ?? null : null);
  const unauthorized = phpError(401, "Требуется вход в систему.", "Unauthorized");
  const validate = (body: Record<string, unknown>) =>
    !String(body.name ?? "").trim() || !String(body.description ?? "").trim()
      ? { status: 400, data: { message: "Validation failed", errors: { Name: ["Поле обязательно для заполнения."] } } }
      : null;

  server.routes.set("GET /api/organizations/categories", () => ({ status: 200, data: db.categories }));
  server.routes.set("POST /api/organizations/categories", ({ authorization, body }) => {
    const u = me(authorization);
    if (!u) return unauthorized;
    if (u.role !== "Admin") return phpError(403, "Доступ запрещён.", "UnauthorizedAccess");
    const name = String((body as { name?: unknown })?.name ?? "").trim().replace(/\s+/g, " ");
    if (!name) return { status: 400, data: { message: "Validation failed", errors: { name: ["Укажите название категории."] } } };
    if (["спорт", "экология"].includes(name.toLowerCase()) || db.categories.some(c => c.name.toLowerCase() === name.toLowerCase())) {
      return phpError(409, `Категория «${name}» уже есть в списке.`, "Conflict");
    }
    const created = { code: `custom-${(db.categories.length + 1).toString(16).padStart(12, "0")}`, name };
    db.categories.push(created);
    return { status: 201, data: created };
  });
  server.routes.set("POST /api/organizations", ({ authorization, body }) => {
    const u = me(authorization);
    if (!u) return unauthorized;
    if (u.role !== "Admin") return phpError(403, "Доступ запрещён.", "UnauthorizedAccess");
    const b = (body ?? {}) as Record<string, unknown>;
    const invalid = validate(b);
    if (invalid) return invalid;
    const id = `0f${(db.orgs.length + 2).toString(16).padStart(6, "0")}-0000-4000-8000-000000000000`;
    db.orgs.push({ id, ...b });
    return { status: 201, data: details(id, b) };
  });
  server.routes.set("PUT /api/organizations/:id", ({ authorization, path, body }) => {
    const u = me(authorization);
    if (!u) return unauthorized;
    if (u.role !== "Admin" && !(db.orgOrganizers[path.id] ?? []).includes(u.id)) return phpError(403, "Доступ запрещён.", "UnauthorizedAccess");
    const b = (body ?? {}) as Record<string, unknown>;
    const invalid = validate(b);
    if (invalid) return invalid;
    db.orgs = db.orgs.filter(o => o.id !== path.id).concat({ id: path.id, ...b });
    return { status: 200, data: details(path.id, b) };
  });
});

let saved: OrganizationDetails[] = [];
const renderForm = async (user: PhpUser, initial: OrganizationDetails | null = null) => {
  saved = [];
  world.signIn(user);
  render(
    <NotificationProvider>
      <AuthProvider>
        <OrganizationForm initial={initial} onSaved={o => { saved.push(o); }} />
      </AuthProvider>
    </NotificationProvider>,
  );
  await waitFor(() => expect(server.requestLog.some(r => r.includes("/api/users/me"))).toBe(true));
  await new Promise(r => setTimeout(r, 0));
};
const fill = (id: string, value: string) => fireEvent.change(document.getElementById(id) as HTMLInputElement, { target: { value } });
const fillRequired = () => {
  fill("org-name", "Экодобро");
  fireEvent.change(document.getElementById("org-desc") as HTMLTextAreaElement, { target: { value: "Помогаем природе" } });
};
const submit = () => fireEvent.click(screen.getByRole("button", { name: /Создать|Сохранить/ }));
const stored = () => db.orgs.at(-1) as Record<string, unknown>;

describe("OrganizationForm: address, social links and the join form", () => {
  it("stores the trimmed address, the four social links and the link to the join form", async () => {
    await renderForm(admin);
    fillRequired();
    fill("org-address", "  ул. Ленина, 12, офис 3 ");
    fill("org-telegram", "@ecodobro");
    fill("org-instagram", "https://instagram.com/ecodobro");
    fill("org-facebook", "https://facebook.com/ecodobro");
    fill("org-vk", "https://vk.com/ecodobro");
    fill("org-join", "https://forms.gle/abc123");

    submit();

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].name).toBe("Экодобро");
    expect(stored()).toMatchObject({
      address: "ул. Ленина, 12, офис 3", telegramUrl: "@ecodobro", instagramUrl: "https://instagram.com/ecodobro",
      facebookUrl: "https://facebook.com/ecodobro", vkUrl: "https://vk.com/ecodobro", joinFormUrl: "https://forms.gle/abc123",
    });
  });

  it("leaves the optional fields empty (null) when nothing or only spaces are typed", async () => {
    await renderForm(admin);
    fillRequired();
    fill("org-address", "   ");

    submit();

    await waitFor(() => expect(db.orgs).toHaveLength(1));
    expect(stored()).toMatchObject({ address: null, facebookUrl: null, telegramUrl: null, instagramUrl: null, vkUrl: null, joinFormUrl: null, customCategories: [] });
  });

  it("does not send a link that is not http(s) and says which one is wrong", async () => {
    await renderForm(admin);
    fillRequired();
    fill("org-join", "javascript:alert(1)");

    submit();

    expect((await screen.findByRole("alert")).textContent).toContain("Форма вступления");
    expect(db.orgs).toHaveLength(0);
  });

  it("double click on create makes one organization", async () => {
    await renderForm(admin);
    fillRequired();
    const button = screen.getByRole("button", { name: /Создать|Сохранить/ });
    fireEvent.click(button);
    fireEvent.click(button);

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(db.orgs).toHaveLength(1);
  });

  it("server failure (500 / 403) keeps the form with an error and nothing saved", async () => {
    for (const fault of [php500, php403]) {
      cleanup();
      server.routes.set("POST /api/organizations", () => fault);
      await renderForm(admin);
      fillRequired();
      submit();
      expect((await screen.findByRole("alert")).textContent).toMatch(/Сервер временно недоступен|нет прав/i);
      expect(saved).toHaveLength(0);
    }
  });
});

describe("OrganizationForm: own categories", () => {
  it("the administrator adds a category with the plus button, it is chosen right away and stored with the organization", async () => {
    await renderForm(admin);
    fillRequired();

    fireEvent.click(screen.getByRole("button", { name: "Добавить своё направление" }));
    const input = screen.getByLabelText("Название нового направления");
    fireEvent.change(input, { target: { value: "  Помощь   соседям " } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(await screen.findByRole("button", { name: "Помощь соседям", pressed: true })).toBeTruthy();
    expect(db.categories).toEqual([{ code: "custom-000000000001", name: "Помощь соседям" }]);
    submit();

    await waitFor(() => expect(db.orgs).toHaveLength(1));
    expect(stored().customCategories).toEqual(["custom-000000000001"]);
  });

  it("an organizer edits own organization: picks an existing category but cannot add new ones", async () => {
    db.categories.push({ code: "custom-aaaaaaaaaaaa", name: "Донорство" });
    await renderForm(organizer, details(ORG_ID, { name: "Экодобро", description: "Помогаем природе" }));

    expect(screen.queryByRole("button", { name: "Добавить своё направление" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Донорство" }));
    submit();

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(stored()).toMatchObject({ id: ORG_ID, customCategories: ["custom-aaaaaaaaaaaa"] });
  });

  it("explains a refusal of the server (409) and keeps the typed name", async () => {
    await renderForm(admin);

    fireEvent.click(screen.getByRole("button", { name: "Добавить своё направление" }));
    const input = screen.getByLabelText("Название нового направления");
    fireEvent.change(input, { target: { value: "Спорт" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(await screen.findByText(/уже есть в списке/)).toBeTruthy();
    expect((input as HTMLInputElement).value).toBe("Спорт");
    expect(db.categories).toEqual([]);
  });
});
