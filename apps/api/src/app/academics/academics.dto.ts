import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { IsRecordId } from '../validation/is-record-id';

export class ScheduleEntryDto {
  /** `Date.getUTCDay()` convention: 0 = Sunday. */
  @IsInt() @Min(0) @Max(6) weekday!: number;
  @IsUUID() periodId!: string;
  @IsOptional() @IsRecordId() subjectId?: string;
  @IsOptional() @IsRecordId() teacherId?: string;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}

export class ReplaceScheduleDto {
  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => ScheduleEntryDto)
  entries!: ScheduleEntryDto[];
}

/** P9-9. One subject on a class's curriculum, with the teacher who teaches it. */
export class ClassSubjectDto {
  @IsRecordId() subjectId!: string;
  @IsOptional() @IsRecordId() teacherId?: string;
  @IsOptional() @IsInt() @Min(0) @Max(40) weeklyHours?: number;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}

export class ReplaceCurriculumDto {
  @IsArray() @ArrayMaxSize(60) @ValidateNested({ each: true }) @Type(() => ClassSubjectDto)
  subjects!: ClassSubjectDto[];
}
