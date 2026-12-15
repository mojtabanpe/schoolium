import {
  assertSubdomainAllowed,
  buildDefaultSiteAppRecords,
  normalizeSubdomain,
  ProvisionSchoolError,
} from './provision-trial-school.lib';

describe('provision-trial-school.lib', () => {
  it('normalizeSubdomain lowercases and trims', () => {
    expect(normalizeSubdomain('  Shajare-Tayyebeh ')).toBe('shajare-tayyebeh');
  });

  it('rejects reserved subdomains', () => {
    expect(() => assertSubdomainAllowed('dashboard')).toThrow(
      ProvisionSchoolError,
    );
    expect(() => assertSubdomainAllowed('demo')).toThrow(ProvisionSchoolError);
  });

  it('rejects invalid subdomain characters', () => {
    expect(() => assertSubdomainAllowed('school_name')).toThrow(
      ProvisionSchoolError,
    );
  });

  it('buildDefaultSiteAppRecords includes theme settings and one hero slide', () => {
    const records = buildDefaultSiteAppRecords(
      'school-uuid',
      'مدرسه آزمایشی',
      '2026-12-15T00:00:00.000Z',
    );
    expect(records.some((r) => r.sourceId === 'school_name')).toBe(true);
    expect(
      records.filter((r) => r.sourceTable.endsWith('site_slides')),
    ).toHaveLength(1);
    expect(
      records.find((r) => r.sourceTable.endsWith('site_slides'))?.sourceId,
    ).toBe('default-hero-school-uuid');
  });
});
