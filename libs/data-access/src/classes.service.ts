import { inject, Injectable } from '@angular/core';
import type { SchoolClass } from '@schoolium/shared/types';
import { ApiClient } from './api-client';

@Injectable({ providedIn: 'root' })
export class ClassesService {
  private readonly api = inject(ApiClient);

  list(schoolId?: string) {
    const query = schoolId ? `?schoolId=${encodeURIComponent(schoolId)}` : '';
    return this.api.get<SchoolClass[]>(`/classes${query}`);
  }

  create(payload: Omit<SchoolClass, 'id'>) {
    return this.api.post<SchoolClass, Omit<SchoolClass, 'id'>>(
      '/classes',
      payload,
    );
  }
}
