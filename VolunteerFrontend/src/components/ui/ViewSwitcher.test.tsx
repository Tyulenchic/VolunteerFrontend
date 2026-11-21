import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { useState } from "react";
import { VIEW_ICONS, ViewSwitcher, useViewMode, type ViewOption } from "./ViewSwitcher";

type V = "tickets" | "portrait";
const OPTIONS: ViewOption<V>[] = [
  { value: "tickets", label: "Билеты", icon: VIEW_ICONS.tickets },
  { value: "portrait", label: "Плитка 4:5", hint: "Как в Instagram", icon: VIEW_ICONS.portrait },
];

function Harness() {
  const [v, setV] = useState<V>("tickets");
  return <><ViewSwitcher value={v} options={OPTIONS} onChange={setV} /><p data-testid="current">{v}</p></>;
}

beforeEach(() => localStorage.clear());
afterEach(() => cleanup());

describe("ViewSwitcher", () => {
  it("opens a menu of views with the current one checked and switches on click", () => {
    render(<Harness />);
    const button = screen.getByRole("button", { name: "Вид: Билеты" });
    expect(button.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(button);
    const items = screen.getAllByRole("menuitemradio");
    expect(items.map(i => i.getAttribute("aria-checked"))).toEqual(["true", "false"]);

    fireEvent.click(screen.getByRole("menuitemradio", { name: /Плитка 4:5/ }));
    expect(screen.getByTestId("current").textContent).toBe("portrait");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByRole("button", { name: "Вид: Плитка 4:5" })).toBeTruthy();
  });

  it("works from the keyboard: arrow down opens, arrows move, Escape closes and returns focus", () => {
    render(<Harness />);
    const button = screen.getByRole("button", { name: "Вид: Билеты" });
    fireEvent.keyDown(button, { key: "ArrowDown" });
    expect(document.activeElement?.textContent).toContain("Билеты");

    fireEvent.keyDown(screen.getByRole("menu"), { key: "ArrowDown" });
    expect(document.activeElement?.textContent).toContain("Плитка 4:5");

    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(button);
  });
});

describe("useViewMode", () => {
  it("remembers the choice for the next visit and ignores unknown saved values", () => {
    const first = renderHook(() => useViewMode<V>("events", ["tickets", "portrait"], "tickets"));
    expect(first.result.current[0]).toBe("tickets");
    act(() => first.result.current[1]("portrait"));
    first.unmount();

    expect(renderHook(() => useViewMode<V>("events", ["tickets", "portrait"], "tickets")).result.current[0]).toBe("portrait");

    localStorage.setItem("view.news", "bogus");
    expect(renderHook(() => useViewMode<V>("news", ["tickets", "portrait"], "tickets")).result.current[0]).toBe("tickets");
  });
});
