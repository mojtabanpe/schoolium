import { Module } from '@nestjs/common';
import { DataModule } from '../data/data.module';
import { SeoController } from './seo.controller';
import { SeoService } from './seo.service';

@Module({
  imports: [DataModule],
  controllers: [SeoController],
  providers: [SeoService],
})
export class SeoModule {}
