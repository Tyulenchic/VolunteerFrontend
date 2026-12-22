import { apiClient } from './client';
import { appendCrop } from './images';
import { downloadFile, type DossierFormat } from '../utils/downloadFile';
import type { ImageCropDto } from '../types/organization';
import type { UserResponseDto, UpdateProfileDto, ChangePasswordDto } from '../types/user';

/** Миниатюра собственного аватара независимо от модерации; отдаётся только с токеном. */
export const OWN_AVATAR_THUMBNAIL_URL = '/api/users/me/avatar/thumbnail';

export interface CoverUploadResult {
  coverUrl: string | null;
  coverThumbnailUrl: string | null;
  coverPreviewUrl: string;
  coverStatus: 'Pending' | 'Approved';
  coverCrop: ImageCropDto | null;
}

export const usersApi = {
  // ── Self ──────────────────────────────────────────────────────────────────
  getMe: async (): Promise<UserResponseDto> => {
    const { data } = await apiClient.get<UserResponseDto>('/api/users/me');
    return data;
  },
  updateProfile: async (dto: UpdateProfileDto): Promise<UserResponseDto> => {
    const { data } = await apiClient.put<UserResponseDto>('/api/users/me', dto);
    return data;
  },
  changePassword: async (dto: ChangePasswordDto): Promise<void> => {
    await apiClient.put('/api/users/me/password', dto);
  },
  // Upload avatar as multipart/form-data
  // Квадратный кадр (доли 0…1) выбирается в редакторе фото; сервер сжимает фото и проверяет пропорции кадра.
  uploadAvatar: async (file: File, crop?: ImageCropDto | null): Promise<void> => {
    const form = new FormData();
    form.append('file', file);
    appendCrop(form, crop);
    await apiClient.post('/api/users/me/avatar', form, { headers: { 'Content-Type': 'multipart/form-data' } });
  },
  // Только кадр — без повторной загрузки файла и без повторной проверки модератором.
  setAvatarCrop: async (crop: ImageCropDto): Promise<void> => {
    await apiClient.put('/api/users/me/avatar/crop', crop);
  },
  // Сбросить кадр: показывать центральный квадрат.
  resetAvatarCrop: async (): Promise<void> => {
    await apiClient.delete('/api/users/me/avatar/crop');
  },
  deleteAvatar: async (): Promise<void> => {
    await apiClient.delete('/api/users/me/avatar');
  },
  /**
   * Обложка (шапка) профиля. Проверяется модератором, как аватар: пока статус Pending, coverUrl пустой, а своя
   * обложка доступна по coverPreviewUrl с токеном. DELETE убирает обложку (204).
   * Кадр (доли 0…1) выбирается в редакторе фото; оригинал не режется, область показа хранится рядом с файлом.
   */
  uploadCover: async (file: File, crop?: ImageCropDto | null): Promise<CoverUploadResult> => {
    const form = new FormData();
    form.append('file', file);
    appendCrop(form, crop);
    const { data } = await apiClient.post<CoverUploadResult>('/api/users/me/cover', form, { headers: { 'Content-Type': 'multipart/form-data' } });
    return data;
  },
  // Только область показа — без повторной загрузки файла и без повторной проверки модератором.
  setCoverCrop: async (crop: ImageCropDto): Promise<CoverUploadResult> => {
    const { data } = await apiClient.put<CoverUploadResult>('/api/users/me/cover/crop', crop);
    return data;
  },
  // Сбросить область: обложка показывается по центру.
  resetCoverCrop: async (): Promise<CoverUploadResult> => {
    const { data } = await apiClient.delete<CoverUploadResult>('/api/users/me/cover/crop');
    return data;
  },
  deleteCover: async (): Promise<void> => {
    await apiClient.delete('/api/users/me/cover');
  },
  deleteAccount: async (): Promise<void> => {
    await apiClient.delete('/api/users/me');
  },
  /** Скачать все свои данные файлом (Excel / PDF / Word). */
  exportMyData: (format: DossierFormat): Promise<void> =>
    downloadFile('/api/users/me/export', { format }, `moi-dannye.${format}`),
  revokeConsent: async (): Promise<void> => {
    await apiClient.post('/api/users/me/revoke-consent');
  },

};
