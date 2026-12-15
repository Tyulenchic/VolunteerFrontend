import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { bookletApi } from "../../api/booklet";
import { NotificationProvider } from "../../context/NotificationContext";
import { ConfirmProvider } from "../ui/ConfirmDialog";
import type { BookletScan, BookletState } from "../../types/booklet";
import { BookletScansPanel } from "./BookletScans";

// Картинки сканов не публичные: в тесте адрес с токеном превращается в готовую ссылку сразу.
vi.mock("../SecureImage", () => ({ useAuthBlobUrl: (url: string | null) => (url ? `blob:${url}` : null) }));

const scan = (id: string): BookletScan => ({ id, url: `/api/images/${id}/preview`, thumbnailUrl: `/api/images/${id}/preview?thumbnail=true`, uploadedAt: "2026-11-23T08:00:00Z" });
const state = (scans: BookletScan[], over: Partial<BookletState> = {}): BookletState => ({ booklet: null, request: null, canRequest: true, scans, maxScans: 6, ...over });
const file = (name: string, type = "image/jpeg") => new File(["x"], name, { type });

const renderPanel = () => render(<NotificationProvider><ConfirmProvider><BookletScansPanel /></ConfirmProvider></NotificationProvider>);

beforeEach(() => { cleanup(); });
afterEach(() => { vi.restoreAllMocks(); });

describe("BookletScansPanel", () => {
  it("explains what the scan is for and uploads the chosen pages one by one", async () => {
    vi.spyOn(bookletApi, "state").mockResolvedValue(state([]));
    const add = vi.spyOn(bookletApi, "addScan")
      .mockResolvedValueOnce([scan("a")])
      .mockResolvedValueOnce([scan("a"), scan("b")]);
    const { container } = renderPanel();

    expect(await screen.findByText(/Если у вас уже есть бумажная добровольческая книжка/)).toBeTruthy();
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file("p1.jpg"), file("p2.png", "image/png")] } });

    await waitFor(() => expect(add).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("Загружено страниц: 2 из 6")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /Открыть страницу/ })).toHaveLength(2);
  });

  it("skips files that are not pictures and stops at the page limit", async () => {
    vi.spyOn(bookletApi, "state").mockResolvedValue(state([scan("a"), scan("b"), scan("c"), scan("d"), scan("e")]));
    const add = vi.spyOn(bookletApi, "addScan").mockResolvedValue([scan("a"), scan("b"), scan("c"), scan("d"), scan("e"), scan("f")]);
    const { container } = renderPanel();
    await screen.findByText("Загружено страниц: 5 из 6");

    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file("doc.pdf", "application/pdf")] } });
    await waitFor(() => expect(screen.getByRole("button", { name: /Добавить страницу/ })).toBeTruthy());
    expect(add).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { files: [file("p6.jpg"), file("p7.jpg")] } });
    await waitFor(() => expect(add).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/больше не поместится/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Добавить страницу/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("deletes a page after a confirmation and opens a page full size", async () => {
    vi.spyOn(bookletApi, "state").mockResolvedValue(state([scan("a"), scan("b")]));
    const remove = vi.spyOn(bookletApi, "removeScan").mockResolvedValue([scan("b")]);
    renderPanel();

    fireEvent.click(await screen.findByRole("button", { name: "Открыть страницу 1" }));
    const viewer = await screen.findByRole("dialog");
    expect(within(viewer).getByRole("img", { name: /страница 1/ }).getAttribute("src")).toBe("blob:/api/images/a/preview");
    fireEvent.click(within(viewer).getByRole("button", { name: /Закрыть/ }));

    fireEvent.click(screen.getByRole("button", { name: "Удалить страницу 1" }));
    fireEvent.click(await screen.findByRole("button", { name: "Удалить" }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith("a"));
    expect(await screen.findByText("Загружено страниц: 1 из 6")).toBeTruthy();
  });

  it("deletes a page on the profile page too, where no ConfirmProvider is mounted (it is only in the admin layout)", async () => {
    vi.spyOn(bookletApi, "state").mockResolvedValue(state([scan("a"), scan("b")]));
    const remove = vi.spyOn(bookletApi, "removeScan").mockResolvedValue([scan("b")]);
    const ask = vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<NotificationProvider><BookletScansPanel /></NotificationProvider>);

    fireEvent.click(await screen.findByRole("button", { name: "Удалить страницу 1" }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith("a"));
    expect(ask).toHaveBeenCalledWith("Удалить эту страницу скана?");
    expect(await screen.findByText("Загружено страниц: 1 из 6")).toBeTruthy();
  });
});
