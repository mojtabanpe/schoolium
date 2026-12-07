import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { API_URL } from './api-url';

/**
 * Typed HTTP facade over the API. Reads the base URL from the injected `API_URL` token so the
 * library never imports an application's environment file.
 */
@Injectable({ providedIn: 'root' })
export class ApiClient {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_URL);

  get<T>(path: string) {
    return this.http.get<T>(`${this.baseUrl}${path}`);
  }

  post<T, B>(path: string, body: B) {
    return this.http.post<T>(`${this.baseUrl}${path}`, body);
  }

  put<T, B>(path: string, body: B) {
    return this.http.put<T>(`${this.baseUrl}${path}`, body);
  }

  patch<T, B>(path: string, body: B) {
    return this.http.patch<T>(`${this.baseUrl}${path}`, body);
  }

  delete<T>(path: string) {
    return this.http.delete<T>(`${this.baseUrl}${path}`);
  }
}
