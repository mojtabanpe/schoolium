import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, isURL, Matches, Max, MaxLength, Min, ValidateBy, ValidateNested } from 'class-validator';

/**
 * http(s), or a path on this site. Production's storage links are relative —
 * `getPublicUrl` builds them from `apiUrl`, which is `/api` there — so a plain
 * `IsUrl` refused every file an excuse or an assignment carried
 * ("attachments.0.url must be a URL address"). A leading `//` is protocol-relative,
 * i.e. another host, and is not a path.
 */
export function isAttachmentUrl(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  if (/^\/(?![/\\])\S*$/.test(value)) return true;
  return isURL(value, { require_tld: false, protocols: ['http', 'https'], require_protocol: true });
}


/**
 * A file the browser already uploaded (straight to Supabase storage) and now wants
 * recorded. Files uploaded through the API go through `POST /attachments/:ownerType/:ownerId`
 * instead and never need this shape.
 */
export class AttachmentInputDto {
  // http(s) or a same-site path only: this URL is rendered as a link in the
  // dashboard, and the field is client-supplied — nothing else belongs in it.
  @ValidateBy({
    name: 'isAttachmentUrl',
    validator: { validate: isAttachmentUrl, defaultMessage: () => 'نشانی فایل پیوست معتبر نیست' },
  })
  @MaxLength(2000)
  url!: string;
  @IsString() @MaxLength(255) fileName!: string;
  @IsOptional() @IsString() @MaxLength(160) mimeType?: string;
  @IsOptional() @IsInt() @Min(0) @Max(100 * 1024 * 1024) sizeBytes?: number;
}

export class AttachmentListDto {
  @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => AttachmentInputDto)
  attachments!: AttachmentInputDto[];
}

/** P14-1. `PATCH /attachments/:id`: relabel a file or move it to another owner row. */
export class UpdateAttachmentDto {
  @IsOptional() @IsString() @MaxLength(40) label?: string | null;
  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9_-]{1,64}$/) ownerId?: string;
}
