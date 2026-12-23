import { expect, it } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { MY_ID, ok, signedInPage } from "../../test/signedInPage";
import { php500, phpEvent } from "../../test/phpBackend";
import { ProfilePage } from "./ProfilePage";

const openApplications = async () => fireEvent.click(await screen.findByRole("tab", { name: /Мои заявки/ }, { timeout: 3000 }));
const setup = () => {
  const app = signedInPage();
  for (const url of ["/api/users/cities", "/api/organizations/mine/memberships", "/api/organizations/mine/applications"]) app.route(`GET ${url}`, ok([]));
  app.route("GET /api/booklet", ok({ booklet: null, request: null, canRequest: true }));
  const event = phpEvent(1, { title: "Уборка парка" });
  app.world.events = [event];
  app.world.addParticipation(event.id, MY_ID);
  return app;
};

it("UX-02: сбой загрузки заявок не выдаётся за их отсутствие, «Повторить» показывает заявки", async () => {
  const app = setup();
  const real = app.server.routes.get("GET /api/users/me/participations")!;
  app.route("GET /api/users/me/participations", php500);
  app.show("Volunteer", <ProfilePage />);
  await openApplications();

  await screen.findByText("Не удалось загрузить ваши заявки.");
  expect(screen.queryByText(/Вы ещё не подавали заявок/)).toBeNull();

  app.route("GET /api/users/me/participations", real);
  fireEvent.click(screen.getByRole("button", { name: "Повторить" }));
  expect(await screen.findByText("Уборка парка")).toBeTruthy();
});

it("сбой загрузки заявок на главной вкладке — ошибка с «Повторить», а не «0 мероприятий»", async () => {
  const app = setup();
  const real = app.server.routes.get("GET /api/users/me/participations")!;
  app.route("GET /api/users/me/participations", php500);
  app.show("Volunteer", <ProfilePage />);

  await screen.findByText("Не удалось загрузить мероприятия.", {}, { timeout: 3000 });
  expect(screen.queryByText(/Здесь появятся ваши добрые дела/)).toBeNull();
  expect(screen.queryByText(/завершённых мероприятий/i)).toBeNull();

  app.route("GET /api/users/me/participations", real);
  fireEvent.click(screen.getByRole("button", { name: "Повторить" }));
  expect(await screen.findByText(/Здесь появятся ваши добрые дела/)).toBeTruthy();
  expect(screen.getByText(/завершённых мероприятий/i)).toBeTruthy();
});

it("UX-03: если отзыв не прошёл, окно остаётся открытым с причиной и текстом; повтор отзывает заявку", async () => {
  const app = setup();
  let fail = true;
  app.route("POST /api/participations/:id/cancel", () => (fail ? php500 : ok({})));
  app.show("Volunteer", <ProfilePage />);
  await openApplications();
  fireEvent.click(await screen.findByRole("button", { name: "Отозвать" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "Заболела" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Отозвать" }));

  expect((await within(dialog).findByRole("alert")).textContent).toMatch(/^Не удалось отозвать заявку\./);
  expect((within(dialog).getByRole("textbox") as HTMLTextAreaElement).value).toBe("Заболела");

  fail = false;
  fireEvent.click(within(dialog).getByRole("button", { name: "Отозвать" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByText("Отозвана")).toBeTruthy();
});
