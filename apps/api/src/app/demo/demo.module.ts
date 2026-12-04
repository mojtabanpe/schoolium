import { Global, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DemoReadOnlyGuard } from './demo.guard';
import { DemoService } from './demo.service';

/** Demo access rules: read-only guard (registered globally in AppModule) + school scoping. */
@Global()
@Module({
  imports: [AuthModule],
  providers: [DemoService, DemoReadOnlyGuard],
  exports: [DemoService, DemoReadOnlyGuard],
})
export class DemoModule {}
