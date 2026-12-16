import { afterEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "./client";
import { usersApi } from "./users";

afterEach(() => { vi.restoreAllMocks(); });

const result = { coverUrl: null, coverThumbnailUrl: null, coverPreviewUrl: "/api/users/me/cover/image", coverStatus: "Pending", coverCrop: null };

describe("usersApi: cover", () => {
  it("sends the chosen area together with the file", async () => {
    const post = vi.spyOn(apiClient, "post").mockResolvedValue({ data: result });
    await usersApi.uploadCover(new File(["x"], "c.jpg", { type: "image/jpeg" }), { x: 0.1, y: 0.2, width: 0.8, height: 0.5 });

    const form = post.mock.calls[0][1] as FormData;
    expect(post.mock.calls[0][0]).toBe("/api/users/me/cover");
    expect([form.get("cropX"), form.get("cropY"), form.get("cropWidth"), form.get("cropHeight")]).toEqual(["0.1", "0.2", "0.8", "0.5"]);
    expect(form.get("file")).toBeInstanceOf(File);
  });

  it("sends no area fields when the cover is uploaded whole", async () => {
    const post = vi.spyOn(apiClient, "post").mockResolvedValue({ data: result });
    await usersApi.uploadCover(new File(["x"], "c.jpg", { type: "image/jpeg" }));

    expect((post.mock.calls[0][1] as FormData).has("cropX")).toBe(false);
  });

  it("changes and resets only the area of a saved cover", async () => {
    const put = vi.spyOn(apiClient, "put").mockResolvedValue({ data: result });
    const del = vi.spyOn(apiClient, "delete").mockResolvedValue({ data: result });
    await usersApi.setCoverCrop({ x: 0, y: 0.1, width: 1, height: 0.3 });
    await usersApi.resetCoverCrop();

    expect(put).toHaveBeenCalledWith("/api/users/me/cover/crop", { x: 0, y: 0.1, width: 1, height: 0.3 });
    expect(del).toHaveBeenCalledWith("/api/users/me/cover/crop");
  });
});
