import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useSelection } from "./useSelection";

const page1 = ["a", "b", "c"];
const page2 = ["d", "e"];

const setup = (filter = "", total = 5) => renderHook(({ f, t }) => useSelection(f, t), { initialProps: { f: filter, t: total } });

describe("useSelection", () => {
  it("one record, then several; the counter follows", () => {
    const { result } = setup();
    act(() => result.current.toggle("a"));
    expect(result.current.count).toBe(1);
    expect(result.current.active).toBe(true);
    act(() => result.current.toggle("c"));
    expect(result.current.ids.sort()).toEqual(["a", "c"]);
    expect(result.current.pageState(page1)).toBe("some");
    act(() => result.current.toggle("a"));
    expect(result.current.count).toBe(1);
  });

  it("selects the whole page and clears it again", () => {
    const { result } = setup();
    act(() => result.current.togglePage(page1));
    expect(result.current.pageState(page1)).toBe("all");
    expect(result.current.count).toBe(3);
    act(() => result.current.togglePage(page1));
    expect(result.current.count).toBe(0);
    expect(result.current.active).toBe(false);
  });

  it("keeps the selection while the pages change", () => {
    const { result } = setup();
    act(() => result.current.togglePage(page1));
    // another page is on screen: its records are not selected, the first page still is
    expect(result.current.pageState(page2)).toBe("none");
    act(() => result.current.toggle("d"));
    expect(result.current.count).toBe(4);
    expect(result.current.pageState(page1)).toBe("all");
  });

  it("all results of the filter differ from the page: unticked records are excluded, the count uses the total", () => {
    const { result } = setup("status=Draft", 120);
    act(() => result.current.togglePage(page1));
    act(() => result.current.selectAllMatching());
    expect(result.current.allMatching).toBe(true);
    expect(result.current.count).toBe(120);
    expect(result.current.isSelected("never-loaded")).toBe(true);
    act(() => result.current.toggle("b"));
    expect(result.current.count).toBe(119);
    expect(result.current.excluded).toEqual(["b"]);
    expect(result.current.ids).toEqual([]);
  });

  it("cancel returns to the normal mode; a new filter starts with nothing selected", () => {
    const { result, rerender } = setup("q=1", 10);
    act(() => result.current.selectAllMatching());
    act(() => result.current.clear());
    expect(result.current.active).toBe(false);
    act(() => result.current.toggle("a"));
    rerender({ f: "q=2", t: 10 });
    expect(result.current.count).toBe(0);
    expect(result.current.isSelected("a")).toBe(false);
  });

  it("selection mode is its own state: off by default, «Отменить» clears and switches it off", () => {
    const { result } = setup();
    expect(result.current.isSelectionMode).toBe(false);
    act(() => result.current.enterSelectionMode());
    expect(result.current.isSelectionMode).toBe(true);
    expect(result.current.count).toBe(0);
    act(() => result.current.toggle("a"));
    act(() => result.current.clear());
    expect(result.current.isSelectionMode).toBe(true); // «Снять выделение» keeps the mode
    act(() => result.current.toggle("b"));
    act(() => result.current.exitSelectionMode());
    expect(result.current.isSelectionMode).toBe(false);
    expect(result.current.count).toBe(0);
    expect(result.current.isSelected("b")).toBe(false);
  });

  it("a filter change empties the selection but leaves the mode on", () => {
    const { result, rerender } = setup();
    act(() => result.current.enterSelectionMode());
    act(() => result.current.togglePage(page1));
    rerender({ f: "status=Draft", t: 5 });
    expect(result.current.count).toBe(0);
    expect(result.current.isSelectionMode).toBe(true);
  });
});
