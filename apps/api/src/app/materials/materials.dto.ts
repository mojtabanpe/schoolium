import { ArrayMaxSize, IsArray, IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { MaterialAudience } from '../../generated/prisma/enums';

export class MaterialDto {
  @IsString() @MaxLength(180) title!: string;
  @IsOptional() @IsString() @MaxLength(4000) description?: string;
  /** `app_records` source id of `public.subjects`; a material may also belong to none. */
  @IsOptional() @IsString() @MaxLength(64) subjectId?: string;
  /** The classes a `CLASS` material is shared with — one or several. */
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsString({ each: true }) @MaxLength(64, { each: true }) classIds?: string[];
  @IsEnum(MaterialAudience) audience!: MaterialAudience;
}

export class UpdateMaterialDto {
  @IsOptional() @IsString() @MaxLength(180) title?: string;
  @IsOptional() @IsString() @MaxLength(4000) description?: string;
  @IsOptional() @IsString() @MaxLength(64) subjectId?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsString({ each: true }) @MaxLength(64, { each: true }) classIds?: string[];
  @IsOptional() @IsEnum(MaterialAudience) audience?: MaterialAudience;
}
