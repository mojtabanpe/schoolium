import { BadRequestException } from '@nestjs/common';
import { StorageService } from './storage.service';

describe('StorageService.target', () => {
  const service = new StorageService();

  it('keeps a file inside the bucket it was addressed to', () => {
    expect(service.target('attachments', 'student_document/abc/file.png')).toContain(
      `attachments${require('node:path').sep}student_document`,
    );
  });

  /**
   * The bug this pins: joining the bucket before normalising let `..` segments
   * collapse the bucket away, so an attachment upload could land in — and overwrite —
   * public site media. See `AttachmentsController` for where the owner id enters.
   */
  it('refuses a path that climbs out of its bucket into another one', () => {
    expect(() => service.target('attachments', 'student_document/../../site-media/slides/x.png')).toThrow(
      BadRequestException,
    );
  });

  it('refuses absolute paths and the bucket root itself', () => {
    expect(() => service.target('attachments', '/etc/passwd')).toThrow(BadRequestException);
    expect(() => service.target('attachments', '..')).toThrow(BadRequestException);
    expect(() => service.target('attachments', '.')).toThrow(BadRequestException);
  });

  it('refuses a bucket name that is not a plain identifier', () => {
    expect(() => service.target('../etc', 'x.png')).toThrow(BadRequestException);
  });
});
