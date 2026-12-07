import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { PrismaModule } from '../prisma/prisma.module';
import { TenantContextInterceptor } from './tenant-context.interceptor';
import { TenantService } from './tenant.service';

@Global()
@Module({
  imports: [PrismaModule],
  providers: [
    TenantService,
    {
      provide: APP_INTERCEPTOR,
      useClass: TenantContextInterceptor,
    },
  ],
  exports: [TenantService],
})
export class TenantModule {}
