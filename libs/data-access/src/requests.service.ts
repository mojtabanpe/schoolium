import { inject, Injectable } from '@angular/core';
import type { SiteRequest, SiteRequestInput } from '@schoolium/shared/types';
import { ApiClient } from './api-client';

@Injectable({ providedIn: 'root' })
export class RequestService {
  private readonly api = inject(ApiClient);

  submit(payload: SiteRequestInput) {
    return this.api.post<{ id: string }, SiteRequestInput>(
      '/requests',
      payload,
    );
  }

  list() {
    return this.api.get<SiteRequest[]>('/requests');
  }
}
