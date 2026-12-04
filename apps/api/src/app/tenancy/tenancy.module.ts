import { Global, Module } from '@nestjs/common';
import { TenancyService } from './tenancy.service';

/** Membership-based school scoping. DemoModule and PrismaModule are global. */
@Global()
@Module({
  providers: [TenancyService],
  exports: [TenancyService],
})
export class TenancyModule {}
