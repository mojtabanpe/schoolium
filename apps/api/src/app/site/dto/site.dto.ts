import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { SUBDOMAIN_PATTERN } from '../reserved-subdomains';

export const SITE_TEMPLATES = ['default'] as const;

export class UpsertSiteDto {
  /** Required the first time; afterwards only the platform operator may change it. */
  @IsOptional()
  @IsString()
  @Matches(SUBDOMAIN_PATTERN, {
    message: 'زیردامنه باید ۳ تا ۳۰ حرف کوچک انگلیسی، عدد یا خط تیره باشد',
  })
  subdomain?: string;

  @IsOptional()
  @IsIn(SITE_TEMPLATES)
  template?: string;

  @IsOptional()
  @Matches(/^#[0-9a-fA-F]{6}$/, { message: 'رنگ برند باید مثل #1f6b3a باشد' })
  brandColor?: string;

  /** https only: rendered as <img src>. Empty string clears it. */
  @IsOptional()
  @ValidateIf((_o: unknown, v: unknown) => v !== '')
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(500)
  logoUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  tagline?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  about?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string;

  @IsOptional()
  @IsBoolean()
  published?: boolean;
}

export class CreateNewsDto {
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  title!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  body!: string;

  @IsOptional()
  @IsBoolean()
  published?: boolean;
}

export class UpdateNewsDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  title?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  body?: string;

  @IsOptional()
  @IsBoolean()
  published?: boolean;
}
