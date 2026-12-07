import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

/**
 * One line of the import file, exactly as the dashboard read it. Every field is a
 * loose string on purpose: the spreadsheet is the school's, not ours, so a bad cell
 * must come back as that row's error in the preview, not as a 400 for the whole file.
 * `ParentsService.plan` is where the rules live.
 */
export class ParentImportRowDto {
  /** The spreadsheet row number, so the report points at the line to fix. */
  @IsInt() @Min(1) line!: number;
  @IsOptional() @IsString() @MaxLength(40) studentNationalId?: string;
  @IsOptional() @IsString() @MaxLength(40) parentNationalId?: string;
  @IsOptional() @IsString() @MaxLength(40) relation?: string;
  @IsOptional() @IsString() @MaxLength(160) fullName?: string;
  @IsOptional() @IsString() @MaxLength(40) mobile?: string;
  @IsOptional() @IsString() @MaxLength(120) job?: string;
  @IsOptional() @IsString() @MaxLength(200) password?: string;
}

export class ParentImportDto {
  // The preview sends the whole file at once (see `main.ts` for the body limit);
  // the real run sends it in small batches because each new account costs a bcrypt.
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(5000)
  @ValidateNested({ each: true }) @Type(() => ParentImportRowDto)
  rows!: ParentImportRowDto[];
  /** false = only report what would happen; true = do it. */
  @IsBoolean() commit!: boolean;
}

/** «افزودن ولی» on one student's file. */
export class AddParentDto {
  @IsString() @MaxLength(40) parentNationalId!: string;
  @IsIn(['father', 'mother', 'guardian']) relation!: 'father' | 'mother' | 'guardian';
  @IsString() @MinLength(2) @MaxLength(160) fullName!: string;
  @IsString() @MaxLength(40) mobile!: string;
  @IsOptional() @IsString() @MaxLength(120) job?: string;
  /** Legacy field, ignored. The initial password is always the parent national id. */
  @IsOptional() @IsString() @MaxLength(200) password?: string;
}
