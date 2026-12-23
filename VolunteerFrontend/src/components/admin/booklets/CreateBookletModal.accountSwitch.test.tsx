import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { bookletAdminApi } from "../../../api/booklet";
import { NotificationProvider } from "../../../context/NotificationContext";
import type { BookletAccount } from "../../../types/booklet";
import { CreateBookletModal } from "./CreateBookletModal";

vi.mock("../../../context/AuthContext", () => ({
  useAuth: () => ({ user: { firstName: "Анна", lastName: "Админова", email: "admin@example.org" } }),
}));

const account = (over: Partial<BookletAccount>): BookletAccount => ({
  id: "id-1", email: "one@example.org", name: "Петрова Анна Ивановна", lastName: "Петрова", firstName: "Анна", middleName: "Ивановна",
  birthYear: 2004, phone: null, role: "Volunteer", userNumber: 414, legacyWpId: null, userLogin: null, profileBookNumber: null,
  bookletLabel: null, suggestedLabel: "V-00414", suggestedFree: true, ...over,
});
const FIRST = account({});
const SECOND = account({ id: "id-2", email: "two@example.org", name: "Сидоров Олег", lastName: "Сидоров", firstName: "Олег", middleName: null, birthYear: 1999, userNumber: 500, suggestedLabel: "V-00500" });
const EMPTY = account({ id: "id-3", email: "empty@example.org", name: "", lastName: null, firstName: null, middleName: null, birthYear: null, userNumber: 600, suggestedLabel: "V-00600" });

beforeEach(() => {
  cleanup();
  vi.spyOn(bookletAdminApi, "accounts").mockImplementation(async (q: string) => [FIRST, SECOND, EMPTY].filter(a => a.email.startsWith(q)));
  vi.spyOn(bookletAdminApi, "checkNumber").mockImplementation(async (value: string) => ({ valid: true, number: 1, label: value, free: true, holder: null, nextFreeLabel: "V-00999" }));
});
afterEach(() => { vi.restoreAllMocks(); });

const open = () => render(<NotificationProvider><CreateBookletModal onClose={() => undefined} onCreated={() => undefined} /></NotificationProvider>);
const pick = async (email: string) => {
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: email } });
  fireEvent.click(await screen.findByRole("button", { name: new RegExp(email) }));
};
const value = (label: RegExp) => (screen.getByLabelText(label) as HTMLInputElement).value;
const names = () => [value(/^Фамилия/), value(/^Имя/), value(/^Отчество/), value(/^Год рождения/)];

describe("«Выдать книжку без заявки»: ФИО по выбранному аккаунту", () => {
  it("fills the empty fields from the account found by e-mail", async () => {
    open();
    await pick("one@example.org");
    expect(names()).toEqual(["Петрова", "Анна", "Ивановна", "2004"]);
  });

  it("an account without a name leaves the fields empty", async () => {
    open();
    await pick("empty@example.org");
    expect(names()).toEqual(["", "", "", ""]);
  });

  it("keeps what the administrator typed by hand", async () => {
    open();
    fireEvent.change(screen.getByLabelText(/^Фамилия/), { target: { value: "По-документу" } });
    await pick("one@example.org");
    expect(value(/^Фамилия/)).toBe("По-документу");
    expect(value(/^Имя/)).toBe("Анна");
  });

  it("after «Сменить аккаунт» shows the person of the new account, not of the previous one", async () => {
    open();
    await pick("one@example.org");
    fireEvent.click(screen.getByRole("button", { name: "Сменить аккаунт" }));
    await pick("two@example.org");
    expect(names()).toEqual(["Сидоров", "Олег", "", "1999"]);
  });

  it.each([500, 403])("says that the search failed when the server answers %s, not «Ничего не найдено»", async status => {
    vi.spyOn(bookletAdminApi, "accounts").mockRejectedValue({ isAxiosError: true, response: { status, data: {} } });
    open();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "one@example.org" } });
    await waitFor(() => expect(bookletAdminApi.accounts).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText("Ищем…")).toBeNull());
    expect(screen.queryByText("Ничего не найдено")).toBeNull();
  });

  it("says «Ничего не найдено» when there is no such account", async () => {
    open();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "nobody@example.org" } });
    expect(await screen.findByText("Ничего не найдено")).toBeTruthy();
  });

  it("does not save a booklet without a name and shows why", async () => {
    const create = vi.spyOn(bookletAdminApi, "create");
    open();
    await pick("empty@example.org");
    fireEvent.click(screen.getByRole("button", { name: "Выдать книжку" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Укажите фамилию и имя");
    expect(create).not.toHaveBeenCalled();
  });
});
