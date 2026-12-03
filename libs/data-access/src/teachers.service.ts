import { inject, Injectable } from '@angular/core';
import type { Teacher } from '@schoolium/shared/types';
import { ApiClient } from './api-client';

@Injectable({ providedIn: 'root' })
export class TeachersService {
  private readonly api = inject(ApiClient);

  list(schoolId?: string) {
    const query = schoolId ? `?schoolId=${encodeURIComponent(schoolId)}` : '';
    return this.api.get<Teacher[]>(`/teachers${query}`);
  }

  create(payload: Omit<Teacher, 'id'>) {
    return this.api.post<Teacher, Omit<Teacher, 'id'>>('/teachers', payload);
  }
}
