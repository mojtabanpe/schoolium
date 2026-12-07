import { TestBed } from '@angular/core/testing';
import type { WritableSignal } from '@angular/core';
import { vi } from 'vitest';
import { AuthService } from '../core/services/auth';
import { DatabaseService } from '../core/services/database.service';
import { Students } from '../features/students/students';
import { Staff } from '../features/staff/staff';
import { Teachers } from '../features/teachers/teachers';
import { PeopleApi } from './people-api';

interface PersonForm {
  openModal(): void;
  form: { full_name: string; username: string; password: string };
  modalError: WritableSignal<string | null>;
  showModal: WritableSignal<boolean>;
  saving: WritableSignal<boolean>;
  editingId: WritableSignal<string | null>;
}

for (const role of ['student', 'teacher', 'staff'] as const) {
  describe(`${role} registration`, () => {
    let component: PersonForm;
    let save: () => Promise<void>;
    let signUp: ReturnType<typeof vi.fn>;
    let update: ReturnType<typeof vi.fn>;

    beforeEach(() => {
      signUp = vi.fn().mockResolvedValue({ data: { user: { id: 'new-user' } }, error: null });
      update = vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) });
      const query = {
        update,
        select: () => ({ eq: () => ({ order: async () => ({ data: [] }) }) }),
      };
      TestBed.configureTestingModule({
        providers: [
          { provide: DatabaseService, useValue: { client: { auth: { signUp }, from: () => query } } },
          { provide: PeopleApi, useValue: {} },
          { provide: AuthService, useValue: {} },
        ],
      });
      const instance = TestBed.runInInjectionContext(() =>
        role === 'student' ? new Students() : role === 'staff' ? new Staff() : new Teachers(),
      );
      component = instance as unknown as PersonForm;
      save = () =>
        instance instanceof Students
          ? instance['saveStudent']()
          : instance instanceof Staff
            ? instance['saveMember']()
            : instance['saveTeacher']();
      component['openModal']();
      Object.assign(component['form'], { full_name: 'علی رضایی', username: 'ali', password: 'password123' });
    });

    it('shows the API error and preserves the form when account creation fails', async () => {
      const message = 'این ایمیل یا نام کاربری قبلاً ثبت شده است';
      signUp.mockResolvedValue({ data: { user: null }, error: { message } });
      await save();
      expect(component['modalError']()).toBe(message);
      expect(component['showModal']()).toBe(true);
      expect(component['saving']()).toBe(false);
      expect(component['form'].username).toBe('ali');
      expect(update).not.toHaveBeenCalled();
    });

    it('rejects a short password before sending a request', async () => {
      component['form'].password = '1234567';
      await save();
      expect(signUp).not.toHaveBeenCalled();
      expect(component['modalError']()).toBe('رمز عبور باید حداقل ۸ نویسه داشته باشد');
      expect(component['saving']()).toBe(false);
    });

    it('retries profile completion without creating a second account', async () => {
      update.mockReturnValueOnce({ eq: vi.fn().mockResolvedValue({ error: { message: 'ذخیره مشخصات ناموفق بود' } }) });
      await save();
      expect(component['modalError']()).toBe('ذخیره مشخصات ناموفق بود');
      expect(component['showModal']()).toBe(true);
      expect(component['editingId']()).toBe('new-user');
      await save();
      expect(signUp).toHaveBeenCalledTimes(1);
      expect(component['showModal']()).toBe(false);
    });

    it('shows profile edit errors without closing the form', async () => {
      component['editingId'].set('existing-user');
      update.mockReturnValueOnce({ eq: vi.fn().mockResolvedValue({ error: { message: 'نام کاربری تکراری است' } }) });
      await save();
      expect(component['modalError']()).toBe('نام کاربری تکراری است');
      expect(component['showModal']()).toBe(true);
      expect(signUp).not.toHaveBeenCalled();
    });
  });
}
