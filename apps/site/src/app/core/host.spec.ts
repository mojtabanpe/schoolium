import { readableOn } from './brand';
import { resolveSubdomain } from './host';

describe('resolveSubdomain', () => {
  it('takes the single label under the base domain', () => {
    expect(resolveSubdomain('my-school.schoolium.ir', 'schoolium.ir')).toBe(
      'my-school',
    );
    expect(resolveSubdomain('My-School.Schoolium.IR:443', 'schoolium.ir')).toBe(
      'my-school',
    );
  });
  it('rejects nested labels, the bare domain and foreign hosts', () => {
    expect(resolveSubdomain('a.b.schoolium.ir', 'schoolium.ir')).toBeNull();
    expect(resolveSubdomain('schoolium.ir', 'schoolium.ir')).toBeNull();
    expect(resolveSubdomain('evil.com', 'schoolium.ir')).toBeNull();
    expect(
      resolveSubdomain('x.schoolium.ir.evil.com', 'schoolium.ir'),
    ).toBeNull();
  });
  it('uses the dev override only when the host is outside the base domain', () => {
    expect(resolveSubdomain('localhost:4202', 'schoolium.ir', 'rajaei')).toBe(
      'rajaei',
    );
    expect(
      resolveSubdomain('real.schoolium.ir', 'schoolium.ir', 'rajaei'),
    ).toBe('real');
  });
});

describe('readableOn', () => {
  it('picks a contrasting foreground', () => {
    expect(readableOn('#1f6b3a')).toBe('#ffffff');
    expect(readableOn('#ffd54a')).toBe('#0a0a0a');
    expect(readableOn('not-a-color')).toBe('#ffffff');
  });
});
