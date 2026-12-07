import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { AdminModule } from './admin/admin.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import { ClassesModule } from './classes/classes.module';
import { DemoModule } from './demo/demo.module';
import { DemoReadOnlyGuard } from './demo/demo.guard';
import { GradesModule } from './grades/grades.module';
import { PrismaModule } from './prisma/prisma.module';
import { RequestsModule } from './requests/requests.module';
import { SchoolsModule } from './schools/schools.module';
import { SiteModule } from './site/site.module';
import { StudentsModule } from './students/students.module';
import { TeachersModule } from './teachers/teachers.module';
import { TenancyModule } from './tenancy/tenancy.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env.local', '.env'],
    }),
    PrismaModule,
    AuthModule,
    DemoModule,
    TenancyModule,
    AdminModule,
    SchoolsModule,
    SiteModule,
    ClassesModule,
    StudentsModule,
    TeachersModule,
    GradesModule,
    RequestsModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    { provide: APP_GUARD, useExisting: DemoReadOnlyGuard },
  ],
})
export class AppModule {}
