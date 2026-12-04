import { inject, Injectable } from '@angular/core';
import type { Grade } from '@schoolium/shared/types';
import { ApiClient } from './api-client';

export interface GradeFilter {
  classId?: string;
  studentId?: string;
}

@Injectable({ providedIn: 'root' })
export class GradesService {
  private readonly api = inject(ApiClient);

  list(filter: GradeFilter = {}) {
    const params = new URLSearchParams();
    if (filter.classId) params.set('classId', filter.classId);
    if (filter.studentId) params.set('studentId', filter.studentId);
    const query = params.toString();
    return this.api.get<Grade[]>(`/grades${query ? `?${query}` : ''}`);
  }

  create(payload: Omit<Grade, 'id'>) {
    return this.api.post<Grade, Omit<Grade, 'id'>>('/grades', payload);
  }

  update(id: string, payload: Partial<Omit<Grade, 'id'>>) {
    return this.api.patch<Grade, Partial<Omit<Grade, 'id'>>>(
      `/grades/${id}`,
      payload,
    );
  }
}
