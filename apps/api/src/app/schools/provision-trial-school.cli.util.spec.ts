import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  assertNewPasswordFile,
  parseTrialEndArg,
  ProvisionCliError,
} from './provision-trial-school.cli.util';

describe('provision-trial-school CLI helpers', () => {
  it('parseTrialEndArg returns undefined when flag omitted', () => {
    expect(parseTrialEndArg(undefined)).toBeUndefined();
  });

  it('rejects trial end in the past', () => {
    expect(() =>
      parseTrialEndArg('2020-01-01', new Date('2026-12-15T12:00:00Z')),
    ).toThrow(ProvisionCliError);
  });

  it('accepts a future trial end', () => {
    const d = parseTrialEndArg('2027-02-15', new Date('2026-12-15T12:00:00Z'));
    expect(d).toBeInstanceOf(Date);
  });

  it('assertNewPasswordFile succeeds on a new path and rejects existing files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'schoolium-pw-'));
    const path = join(dir, 'admin.txt');
    assertNewPasswordFile(path);
    writeFileSync(path, 'secret\n');
    expect(() => assertNewPasswordFile(path)).toThrow(ProvisionCliError);
  });
});
