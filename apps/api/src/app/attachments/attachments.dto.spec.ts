import 'reflect-metadata';
import { isAttachmentUrl } from './attachments.dto';

describe('isAttachmentUrl', () => {
  it('accepts the relative storage path production uploads produce', () => {
    expect(isAttachmentUrl('/api/storage/public/attendance-documents/u1/abc-IMG_9585.png')).toBe(true);
  });

  it('accepts an absolute http(s) URL', () => {
    expect(isAttachmentUrl('http://localhost:3000/api/storage/public/a/b.pdf')).toBe(true);
    expect(isAttachmentUrl('https://dashboard.schoolium.ir/api/storage/public/a/b.pdf')).toBe(true);
  });

  it('refuses scripts, other schemes and protocol-relative hosts', () => {
    expect(isAttachmentUrl('javascript:alert(1)')).toBe(false);
    expect(isAttachmentUrl('data:text/html,hi')).toBe(false);
    expect(isAttachmentUrl('//evil.example/x.png')).toBe(false);
    expect(isAttachmentUrl('/\\evil.example/x.png')).toBe(false);
    expect(isAttachmentUrl('relative/path.png')).toBe(false);
    expect(isAttachmentUrl(42)).toBe(false);
  });
});
