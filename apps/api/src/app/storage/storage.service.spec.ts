import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { StorageService } from './storage.service';

describe('StorageService.target', () => {
  const service = new StorageService();

  it('keeps a file inside the bucket it was addressed to', () => {
    expect(
      service.target('attachments', 'student_document/abc/file.png'),
    ).toContain(`attachments${require('node:path').sep}student_document`);
  });

  /**
   * The bug this pins: joining the bucket before normalising let `..` segments
   * collapse the bucket away, so an attachment upload could land in — and overwrite —
   * public site media. See `AttachmentsController` for where the owner id enters.
   */
  it('refuses a path that climbs out of its bucket into another one', () => {
    expect(() =>
      service.target(
        'attachments',
        'student_document/../../site-media/slides/x.png',
      ),
    ).toThrow(BadRequestException);
  });

  it('refuses absolute paths and the bucket root itself', () => {
    expect(() => service.target('attachments', '/etc/passwd')).toThrow(
      BadRequestException,
    );
    expect(() => service.target('attachments', '..')).toThrow(
      BadRequestException,
    );
    expect(() => service.target('attachments', '.')).toThrow(
      BadRequestException,
    );
  });

  it('refuses a bucket name that is not a plain identifier', () => {
    expect(() => service.target('../etc', 'x.png')).toThrow(
      BadRequestException,
    );
  });

  describe('multi-tenant A/B isolation (tenantPath)', () => {
    const SCHOOL_A = '11111111-1111-4111-8111-111111111111';
    const SCHOOL_B = '22222222-2222-4222-8222-222222222222';

    it('prefixes relative paths with schools/<schoolId>/ and allows already-scoped paths for the same school', () => {
      expect(service.tenantPath(SCHOOL_A, 'slides/hero.png')).toBe(
        `schools/${SCHOOL_A}/slides/hero.png`,
      );
      expect(
        service.tenantPath(SCHOOL_A, `schools/${SCHOOL_A}/slides/hero.png`),
      ).toBe(`schools/${SCHOOL_A}/slides/hero.png`);
    });

    it('rejects any path targeting another school prefix', () => {
      expect(() =>
        service.tenantPath(SCHOOL_A, `schools/${SCHOOL_B}/slides/hero.png`),
      ).toThrow(ForbiddenException);
    });
  });
});
