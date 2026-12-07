import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BillingUnlockGuard, BillingWriteGuard } from './billing-unlock.guard';
import { BillingController } from './billing.controller';
import { BillingService } from './billing.service';

@Module({
  imports: [AuthModule],
  controllers: [BillingController],
  providers: [BillingService, BillingUnlockGuard, BillingWriteGuard],
})
export class BillingModule {}
