import { describe, expect, it } from "vitest";
import { numberLabel, onlyDigits } from "./BookletNumberField";

describe("numberLabel", () => {
  it("writes the number as V- and five digits", () => {
    expect(numberLabel("414")).toBe("V-00414");
    expect(numberLabel("00414")).toBe("V-00414");
    expect(numberLabel("1234")).toBe("V-01234");
    expect(numberLabel("1")).toBe("V-00001");
    expect(numberLabel("123456")).toBe("V-123456");
  });

  it("gives no number for nothing or zero", () => {
    expect(numberLabel("")).toBeNull();
    expect(numberLabel("0")).toBeNull();
    expect(numberLabel("000")).toBeNull();
  });
});

describe("onlyDigits", () => {
  it("keeps digits only, whatever was typed or pasted", () => {
    expect(onlyDigits("V-01234")).toBe("01234");
    expect(onlyDigits("v 12 34")).toBe("1234");
    expect(onlyDigits("№1234")).toBe("1234");
    expect(onlyDigits("abc")).toBe("");
    expect(onlyDigits("-5")).toBe("5");
    expect(onlyDigits("12.5")).toBe("125");
  });

  it("does not take more than eight digits", () => {
    expect(onlyDigits("1234567890")).toBe("12345678");
  });
});
