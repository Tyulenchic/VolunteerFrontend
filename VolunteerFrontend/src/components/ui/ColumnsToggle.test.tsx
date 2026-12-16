import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ColumnsToggle } from "./ColumnsToggle";
import { useHiddenColumns, type ColumnDef } from "../../hooks/useHiddenColumns";
import { resetAdminPrefsCache } from "../../utils/adminPrefs";

vi.mock("../../context/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));

const COLUMNS: ColumnDef[] = [{ key: "a", label: "Альфа" }, { key: "b", label: "Бета" }];

function Table() {
  const cols = useHiddenColumns("test", COLUMNS);
  return (
    <>
      <ColumnsToggle state={cols} />
      <table><thead><tr>{COLUMNS.filter(c => cols.shown(c.key)).map(c => <th key={c.key}>{c.label}</th>)}</tr></thead></table>
    </>
  );
}

beforeEach(() => { localStorage.clear(); resetAdminPrefsCache(); });
afterEach(() => cleanup());

describe("ColumnsToggle", () => {
  it("hides a column, remembers it, and shows it again", () => {
    render(<Table />);
    fireEvent.click(screen.getByRole("button", { name: /Столбцы/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Альфа" }));

    expect(screen.queryByRole("columnheader", { name: "Альфа" })).toBeNull();
    expect(JSON.parse(localStorage.getItem("admin.prefs.v1.u1")!)["columns.test"]).toEqual(["a"]);

    // После перезагрузки страницы выбор сохраняется.
    cleanup(); resetAdminPrefsCache();
    render(<Table />);
    expect(screen.queryByRole("columnheader", { name: "Альфа" })).toBeNull();
    expect(screen.getByRole("button", { name: /скрыто 1/ })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Столбцы/ }));
    fireEvent.click(screen.getByRole("button", { name: "Показать все" }));
    expect(screen.getByRole("columnheader", { name: "Альфа" })).toBeTruthy();
  });

  it("keeps at least one column visible", () => {
    render(<Table />);
    fireEvent.click(screen.getByRole("button", { name: /Столбцы/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Альфа" }));

    const last = screen.getByRole("checkbox", { name: "Бета" }) as HTMLInputElement;
    expect(last.disabled).toBe(true);
    expect(screen.getByRole("columnheader", { name: "Бета" })).toBeTruthy();
  });
});
