import { inject, Injectable } from '@angular/core';
import type { School } from '@schoolium/shared/types';
import { ApiClient } from './api-client';

@Injectable({ providedIn: 'root' })
export class SchoolsService {
  private readonly api = inject(ApiClient);

  list() {
    return this.api.get<School[]>('/schools');
  }

  get(id: string) {
    return this.api.get<School>(`/schools/${id}`);
  }
}
