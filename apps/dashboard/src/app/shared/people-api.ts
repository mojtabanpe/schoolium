import { inject, Injectable } from '@angular/core';
import { DatabaseService } from '../core/services/database.service';

const AVATAR_BUCKET = 'site-media';
export const MAX_AVATAR_BYTES = 3 * 1024 * 1024;

/**
 * The two things the «دانش‌آموزان» and «معلمان» screens do to a person that the data
 * gateway cannot: delete the account, and give it a photo.
 *
 * Shared rather than copied into both screens, because the delete has real rules
 * behind it (P9-7) and two copies of a destructive call drift apart.
 */
@Injectable({ providedIn: 'root' })
export class PeopleApi {
  private readonly client = inject(DatabaseService).client;

  /**
   * Really deletes the account. The API refuses to delete anyone carrying financial
   * records, the last super admin, or the caller themselves, and answers with the
   * reason — which is shown as-is, because "deactivate instead" is the useful half of
   * that message.
   */
  async deleteUser(id: string): Promise<void> {
    const { error } = await this.client.send({ path: `/users/${id}`, method: 'DELETE' });
    if (error) throw new Error(error.message);
  }

  /** Super admin only: set a teacher's, student's or parent's password (the API refuses admins). */
  async setPassword(id: string, newPassword: string): Promise<void> {
    const { error } = await this.client.send({ path: `/users/${id}/password`, method: 'POST', body: { newPassword } });
    if (error) throw new Error(error.message);
  }

  /**
   * Store a profile photo and point the person's row at it.
   *
   * P9-4: the photo belongs to the school's record of the student, so it is set here
   * by the office rather than on «پروفایل من», where a student may change nothing but
   * their password.
   */
  async setAvatar(userId: string, file: File): Promise<string> {
    if (!file.type.startsWith('image/')) throw new Error('فقط فایل تصویری مجاز است');
    if (file.size > MAX_AVATAR_BYTES) throw new Error('حجم تصویر باید کمتر از ۳ مگابایت باشد');

    const extension = (file.name.split('.').pop() ?? 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
    const path = `avatars/${userId}/${crypto.randomUUID()}.${extension || 'jpg'}`;
    const { error } = await this.client.storage
      .from(AVATAR_BUCKET)
      .upload(path, file, { cacheControl: '3600' });
    if (error) throw new Error('بارگذاری تصویر ناموفق بود');

    const { data } = this.client.storage.from(AVATAR_BUCKET).getPublicUrl(path);
    const update = await this.client
      .from('profiles')
      .update({ avatar_url: data.publicUrl })
      .eq('id', userId);
    if (update.error) throw new Error(update.error.message);
    return data.publicUrl;
  }

  /** Clearing the photo leaves the stored file alone — it may be an earlier version. */
  async clearAvatar(userId: string): Promise<void> {
    const { error } = await this.client
      .from('profiles')
      .update({ avatar_url: null })
      .eq('id', userId);
    if (error) throw new Error(error.message);
  }
}
