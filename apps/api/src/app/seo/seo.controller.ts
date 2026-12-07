import { Controller, Get, Header } from '@nestjs/common';
import { SeoService } from './seo.service';

/** Served at /sitemap.xml too: nginx rewrites that path here. */
@Controller('seo')
export class SeoController {
  constructor(private readonly seo: SeoService) {}

  @Get('sitemap.xml')
  @Header('Content-Type', 'application/xml; charset=utf-8')
  @Header('Cache-Control', 'public, max-age=3600')
  sitemap(): Promise<string> {
    return this.seo.sitemap();
  }
}
