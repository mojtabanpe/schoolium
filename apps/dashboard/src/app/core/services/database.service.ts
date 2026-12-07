import { Injectable } from '@angular/core';
import { DataClient } from '@schoolium/data-client';
import { environment } from '../../../environments/environment';

@Injectable({ providedIn: 'root' })
export class DatabaseService {
  readonly client = new DataClient(environment.apiUrl);
}
