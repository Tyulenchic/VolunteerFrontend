import { expect, it } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { FakeServer } from "../test/fakeServer";
import { php500 } from "../test/phpBackend";
import { renderRoutes } from "../test/render";
import { FeedbackProvider, useFeedback } from "./FeedbackContext";

const Open = () => { const { openFeedback } = useFeedback(); return <button onClick={openFeedback}>Открыть</button>; };
const successMarks = () => document.querySelectorAll(".fa-check-circle").length;

it("UX-04: сбой отправки показан ошибкой в окне, текст сохранён; повторная отправка проходит", async () => {
  const server = new FakeServer();
  server.routes.set("POST /api/feedback", () => php500);
  renderRoutes([{ path: "/", element: <FeedbackProvider><Open /></FeedbackProvider> }]);
  fireEvent.click(screen.getByRole("button", { name: "Открыть" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByPlaceholderText("Ваше имя"), { target: { value: "Ольга" } });
  fireEvent.change(within(dialog).getByPlaceholderText("you@example.com"), { target: { value: "olga@example.test" } });
  const message = within(dialog).getByPlaceholderText(/Опишите ваш вопрос/) as HTMLTextAreaElement;
  fireEvent.change(message, { target: { value: "Хочу помочь" } });
  fireEvent.submit(dialog.querySelector("form")!);

  expect((await within(dialog).findByRole("alert")).textContent).toMatch(/^Не удалось отправить сообщение\./);
  expect(successMarks()).toBe(0);
  expect(message.value).toBe("Хочу помочь");

  server.routes.set("POST /api/feedback", () => ({ status: 201, data: {} }));
  fireEvent.submit(dialog.querySelector("form")!);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(successMarks()).toBe(1);
});
