import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ProfileView } from "./ProfileView";
import { CoverEditButton } from "./CoverEditButton";
import { PURPOSES, cropFocus, fitCropToFrame } from "../ImageCropper";
import type { PublicUserDto } from "../../types/user";

vi.mock("./useProfileEvents", () => ({ useProfileEvents: () => ({ items: [], loading: false }) }));

afterEach(cleanup);

const user = (over: Partial<PublicUserDto>): PublicUserDto => ({
  id: "u1", role: "Volunteer", createdAt: "2026-01-01T00:00:00Z", firstName: "Анна", lastName: null, middleName: null,
  birthYear: null, city: null, bookNumber: null, bio: null, socialLinks: [], avatarUrl: null, events: [], phoneNumber: null,
  organizations: [], ...over,
});

const coverImage = () => document.querySelector(".vol-profile-cover-photo img") as HTMLImageElement;

describe("profile header cover", () => {
  it("shows the area the owner chose, not the middle of the picture", () => {
    render(<MemoryRouter><ProfileView user={user({ coverUrl: "/api/images/c1", coverCrop: { x: 0.1, y: 0.6, width: 0.8, height: 0.2 } })} /></MemoryRouter>);

    expect(coverImage().getAttribute("src")).toBe("/api/images/c1");
    // до измерения рамки картинка встаёт центром выбранной области: 50% по ширине, 70% по высоте
    expect(coverImage().style.objectPosition).toBe("50% 70%");
  });

  it("keeps the standard cover in the middle and ignores a crop that belongs to a hidden cover", () => {
    render(<MemoryRouter><ProfileView user={user({ coverUrl: null, coverCrop: { x: 0, y: 0.9, width: 0.5, height: 0.1 } })} /></MemoryRouter>);

    expect(coverImage().style.objectPosition).toBe("50% 50%");
  });
});

describe("the frame of the cover", () => {
  it("is one wide frame that fits the phone header and the computer header", () => {
    const cfg = PURPOSES.profileCover;
    expect(cfg.aspect).toBeCloseTo(3.5);
    expect(cfg.previews?.map(p => p.aspect)).toEqual([12 / 5, 5]);
  });

  it("keeps the chosen centre in every header size", () => {
    const crop = { x: 0.1, y: 0.3, width: 0.8, height: 0.4 };
    for (const frame of [12 / 5, 3, 5]) {
      const win = fitCropToFrame(crop, 3, frame);
      expect(win.x + win.width / 2).toBeCloseTo(0.5);
      expect(win.y + win.height / 2).toBeCloseTo(0.5);
      expect((win.width * 3) / win.height).toBeCloseTo(frame);
    }
    expect(cropFocus(crop)).toBe("50% 50%");
  });
});

describe("CoverEditButton", () => {
  it("offers the area of a saved cover, and only for a saved cover", () => {
    const onCrop = vi.fn();
    const { rerender } = render(<CoverEditButton hasCustom={false} onPick={vi.fn()} onCrop={onCrop} onRemove={vi.fn()} />);
    expect(screen.getByRole("button", { name: /Загрузить обложку/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Изменить кадр обложки" })).toBeNull();

    rerender(<CoverEditButton hasCustom onPick={vi.fn()} onCrop={onCrop} onRemove={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Изменить кадр обложки" }));
    expect(onCrop).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Убрать обложку" })).toBeTruthy();
  });

  it("opens the editor instead of the file chooser", () => {
    const onPick = vi.fn();
    render(<CoverEditButton hasCustom onPick={onPick} onCrop={vi.fn()} onRemove={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Изменить обложку/ }));
    expect(onPick).toHaveBeenCalledTimes(1);
  });
});
