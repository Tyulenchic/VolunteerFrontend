import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { ConfirmProvider } from "../../components/ui/ConfirmDialog";
import { AdminParticipationsPage } from "./AdminParticipationsPage";
import { FakeServer } from "../../test/fakeServer";
import { PhpWorld, phpEvent, phpUser } from "../../test/phpBackend";
import { renderRoutes } from "../../test/render";

/** Ссылки на профиль волонтёра. Список приходит из модели PHP GET /api/admin/participations ({ items, total }). */

let world: PhpWorld;
const admin = phpUser(100, { role: "Admin" });
const irina = phpUser(3, { firstName: "Ирина", lastName: "Петрова" });

beforeEach(() => {
  cleanup();
  localStorage.clear();
  world = new PhpWorld(new FakeServer());
  world.events = [phpEvent(1, { title: "Уборка набережной" })];
  world.users = [irina];
  world.addParticipation(world.events[0].id, irina.id);
  world.signIn(admin);
});

const renderPage = () =>
  renderRoutes([{ path: "/admin/participations", element: <ConfirmProvider><AdminParticipationsPage /></ConfirmProvider> }], ["/admin/participations"]);

describe("AdminParticipationsPage: volunteer profile", () => {
  it("links the volunteer's name and the profile button to the profile in a new tab", async () => {
    renderPage();

    const name = await screen.findByRole("link", { name: "Ирина Петрова" });
    expect(name.getAttribute("href")).toBe(`/users/${irina.id}`);
    expect(name.getAttribute("target")).toBe("_blank");
    const button = screen.getByRole("link", { name: "Профиль: Ирина Петрова" });
    expect(button.getAttribute("href")).toBe(`/users/${irina.id}`);
  });

  it("offers the profile while the administrator reviews the application", async () => {
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: /Одобрить/ }));

    const dialog = await screen.findByRole("dialog");
    const profile = within(dialog).getByRole("link", { name: /Открыть профиль волонтёра/ });
    expect(profile.getAttribute("href")).toBe(`/users/${irina.id}`);
    expect(profile.getAttribute("target")).toBe("_blank");
  });
});
