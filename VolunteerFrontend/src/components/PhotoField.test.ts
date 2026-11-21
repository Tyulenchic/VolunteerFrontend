// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { savePhotoChanges } from './PhotoField';

const crop = { x: 0, y: 0.3, width: 1, height: 0.4 };
const tile = { x: 0, y: 0.1, width: 1, height: 0.8 };

function api() {
  return {
    upload: vi.fn().mockResolvedValue({}), remove: vi.fn().mockResolvedValue({}),
    setCrop: vi.fn().mockResolvedValue({}), resetCrop: vi.fn().mockResolvedValue({}),
    setTileCrop: vi.fn().mockResolvedValue({}), resetTileCrop: vi.fn().mockResolvedValue({}),
  };
}

describe('savePhotoChanges', () => {
  it('a new file is uploaded with its frame, then the tile frame is set again', async () => {
    const a = api();
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    await savePhotoChanges({ file, crop, tileCrop: tile, previewSrc: 'data:' }, true, a);
    expect(a.upload).toHaveBeenCalledWith(file, crop);
    expect(a.setTileCrop).toHaveBeenCalledWith(tile);
    expect(a.upload.mock.invocationCallOrder[0]).toBeLessThan(a.setTileCrop.mock.invocationCallOrder[0]);
  });

  it('new frames of a saved photo are sent without the file', async () => {
    const a = api();
    await savePhotoChanges({ file: null, crop, tileCrop: tile, previewSrc: null }, true, a);
    expect(a.upload).not.toHaveBeenCalled();
    expect(a.setCrop).toHaveBeenCalledWith(crop);
    expect(a.setTileCrop).toHaveBeenCalledWith(tile);
  });

  it('a reset clears both frames, a removal deletes the photo', async () => {
    const reset = api();
    await savePhotoChanges({ file: null, crop: null, tileCrop: null, previewSrc: null, cropReset: true }, true, reset);
    expect(reset.resetCrop).toHaveBeenCalled();
    expect(reset.resetTileCrop).toHaveBeenCalled();

    const removed = api();
    await savePhotoChanges({ file: null, crop: null, previewSrc: null, removed: true }, true, removed);
    expect(removed.remove).toHaveBeenCalled();
    expect(removed.setCrop).not.toHaveBeenCalled();
  });

  it('does nothing without a selection or without a saved photo to frame', async () => {
    const a = api();
    await savePhotoChanges(null, true, a);
    await savePhotoChanges({ file: null, crop, tileCrop: tile, previewSrc: null }, false, a);
    expect(Object.values(a).every(f => f.mock.calls.length === 0)).toBe(true);
  });
});
