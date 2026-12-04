import { inject, Injectable } from '@angular/core';
import type { Student } from '@schoolium/shared/types';
import { ApiClient } from './api-client';

@Injectable({ providedIn: 'root' })
export class StudentsService {
  private readonly api = inject(ApiClient);

  list(schoolId?: string) {
    const query = schoolId ? `?schoolId=${encodeURIComponent(schoolId)}` : '';
    return this.api.get<Student[]>(`/students${query}`);
  }

  create(payload: Omit<Student, 'id'>) {
    return this.api.post<Student, Omit<Student, 'id'>>('/students', payload);
  }

  update(id: string, payload: Partial<Omit<Student, 'id'>>) {
    return this.api.patch<Student, Partial<Omit<Student, 'id'>>>(
      `/students/${id}`,
      payload,
    );
  }
}
