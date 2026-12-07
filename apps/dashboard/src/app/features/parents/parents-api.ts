import { inject, Injectable } from '@angular/core';
import type { ApiResult } from '@schoolium/data-client';
import { DatabaseService } from '../../core/services/database.service';
import type { ParentRelation } from './parent-relation';

export { RELATION_LABELS, type ParentRelation } from './parent-relation';
export type ParentRowOutcome = 'create' | 'link' | 'exists' | 'error';

/** One spreadsheet line as sent to the API; the API owns every rule about it. */
export interface ParentImportRow {
  line: number;
  studentNationalId?: string;
  parentNationalId?: string;
  relation?: string;
  fullName?: string;
  mobile?: string;
  job?: string;
  password?: string;
}

export interface ParentRowResult {
  line: number;
  outcome: ParentRowOutcome;
  message?: string;
  studentId?: string;
  studentName?: string;
  relation?: ParentRelation;
  fullName?: string;
  mobile?: string;
  username?: string;
  password?: string;
}

export interface ImportSummary { create: number; link: number; exists: number; error: number }

export interface ParentAccount {
  id: string;
  fullName: string;
  mobile: string;
  username: string;
  isActive: boolean;
  lastLoginAt: string | null;
  children: { id: string; fullName: string; relation: ParentRelation | null }[];
}

export interface StudentParent {
  linkId: string;
  relation: ParentRelation | null;
  parentId: string;
  fullName: string;
  mobile: string;
  username: string;
  isActive: boolean;
  lastLoginAt: string | null;
}

@Injectable({ providedIn: 'root' })
export class ParentsApi {
  private readonly client = inject(DatabaseService).client;

  list() {
    return this.call<ParentAccount[]>({ path: '/parents' });
  }
  import(rows: ParentImportRow[], commit: boolean) {
    return this.call<{ results: ParentRowResult[]; summary: ImportSummary }>({
      path: '/parents/import',
      method: 'POST',
      body: { rows, commit },
    });
  }
  ofStudent(studentId: string) {
    return this.call<StudentParent[]>({ path: `/parents/students/${studentId}` });
  }
  add(studentId: string, body: { parentNationalId: string; relation: ParentRelation; fullName: string; mobile: string; job?: string; password?: string }) {
    return this.call<ParentRowResult>({ path: `/parents/students/${studentId}`, method: 'POST', body });
  }
  unlink(studentId: string, parentId: string) {
    return this.call<{ ok: true }>({ path: `/parents/students/${studentId}/${parentId}`, method: 'DELETE' });
  }

  private async call<T>(options: Parameters<DatabaseService['client']['send']>[0]): Promise<T> {
    return this.unwrap(await this.client.send<T>(options));
  }
  private unwrap<T>(result: ApiResult<T>): T {
    if (result.error || result.data === null) throw new Error(result.error?.message ?? 'پاسخ نامعتبر');
    return result.data;
  }
}
