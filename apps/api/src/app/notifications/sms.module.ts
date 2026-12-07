import { Module } from '@nestjs/common';
import { IranPayamakService } from './iran-payamak.service';

/**
 * The SMS gateway on its own, so both the notification outbox and the login codes can
 * reach it. `NotificationsModule` imports `AuthModule` (its controller is guarded), so
 * `AuthModule` cannot import `NotificationsModule` back to get at the gateway — this
 * module is the shared leaf that breaks that cycle. It needs no imports of its own:
 * `ConfigModule` is global (`app.module.ts`).
 */
@Module({
  providers: [IranPayamakService],
  exports: [IranPayamakService],
})
export class SmsModule {}
