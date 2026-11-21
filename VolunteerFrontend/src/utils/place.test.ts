import { describe, expect, it } from "vitest";
import { placeLine } from "./place";

describe("placeLine", () => {
  it("does not repeat the city that the address already names", () => {
    expect(placeLine("Днестровск", "г. Днестровск")).toBe("г. Днестровск");
    expect(placeLine("г. Тирасполь", "Тирасполь, ул. Мира, 27")).toBe("Тирасполь, ул. Мира, 27");
    expect(placeLine("Тирасполь", "ТИРАСПОЛЬ")).toBe("ТИРАСПОЛЬ");
  });

  it("joins a city and a street address", () => {
    expect(placeLine("Тирасполь", "ул. Мира, 27")).toBe("Тирасполь, ул. Мира, 27");
    expect(placeLine("Бендеры", "Тираспольское шоссе, 5")).toBe("Бендеры, Тираспольское шоссе, 5");
  });

  it("works with one part missing", () => {
    expect(placeLine("Рыбница", null)).toBe("Рыбница");
    expect(placeLine("", " ул. Ленина, 1 ")).toBe("ул. Ленина, 1");
    expect(placeLine(undefined, undefined)).toBe("");
  });
});
