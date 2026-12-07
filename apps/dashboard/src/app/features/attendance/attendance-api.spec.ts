import { TestBed } from '@angular/core/testing';

import { AttendanceApi } from './attendance-api';

describe('AttendanceApi', () => {
  let service: AttendanceApi;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(AttendanceApi);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
