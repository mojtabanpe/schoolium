import { ROLES_KEY } from '../auth/auth.decorators';
import { AdminController } from './admin.controller';
import { RequestsController } from '../requests/requests.controller';
import { SchoolsController } from '../schools/schools.controller';

/**
 * Role-gate regression: privileged surfaces must stay SUPER_ADMIN-only at the
 * decorator level (RolesGuard enforces these at runtime).
 */
describe('platform-only role gates', () => {
  it('GET /requests is SUPER_ADMIN only', () => {
    expect(
      Reflect.getMetadata(ROLES_KEY, RequestsController.prototype.list),
    ).toEqual(['SUPER_ADMIN']);
  });

  it('POST /schools (tenant creation) is SUPER_ADMIN only', () => {
    expect(
      Reflect.getMetadata(ROLES_KEY, SchoolsController.prototype.create),
    ).toEqual(['SUPER_ADMIN']);
  });

  it('the whole /admin controller is SUPER_ADMIN only', () => {
    expect(Reflect.getMetadata(ROLES_KEY, AdminController)).toEqual([
      'SUPER_ADMIN',
    ]);
  });
});
