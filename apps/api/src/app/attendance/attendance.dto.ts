import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { IsRecordId } from '../validation/is-record-id';
import { AttendanceStatus, ExcuseStatus, ParentMeetingStatus, PeriodKind } from '../../generated/prisma/enums';
import { AttachmentInputDto } from '../attachments/attachments.dto';

export class SchoolPeriodDto {
  @IsOptional() @IsUUID() id?: string;
  @IsString() @MaxLength(80) name!: string;
  @IsInt() @Min(0) @Max(100) sortOrder!: number;
  @IsInt() @Min(0) @Max(1439) startMinute!: number;
  @IsInt() @Min(1) @Max(1440) endMinute!: number;
  /** Omitted means a lesson, which is what every bell was before entry had its own kind. */
  @IsOptional() @IsEnum(PeriodKind) kind?: PeriodKind;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class ReplacePeriodsDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => SchoolPeriodDto)
  periods!: SchoolPeriodDto[];
}

export class AttendanceEntryDto {
  @IsRecordId() studentId!: string;
  @IsEnum(AttendanceStatus) status!: AttendanceStatus;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class RollCallDto {
  /** An imported row, so not RFC 4122 — see `IsRecordId`. */
  @IsRecordId() classId!: string;
  @IsUUID() periodId!: string;
  @IsDateString() date!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => AttendanceEntryDto)
  records!: AttendanceEntryDto[];
}

export class SubmitExcuseDto {
  @IsString() @MaxLength(3000) reason!: string;
  /** Replaces the excuse's evidence outright — omitting it clears the previous files. */
  @IsOptional() @IsArray() @ArrayMaxSize(5) @ValidateNested({ each: true }) @Type(() => AttachmentInputDto)
  attachments?: AttachmentInputDto[];
}

export class ReviewExcuseDto {
  @IsEnum(ExcuseStatus) status!: ExcuseStatus;
  @IsOptional() @IsString() @MaxLength(2000) decisionNote?: string;
}

export class AttendanceSettingsDto {
  @IsInt() @Min(1) @Max(100) monthlyAbsenceThreshold!: number;
  @IsInt() @Min(0) @Max(1439) morningCutoffMinute!: number;
}

export class ParentMeetingUpdateDto {
  @IsOptional() @IsEnum(ParentMeetingStatus) status?: ParentMeetingStatus;
  @IsOptional() @IsDateString() scheduledAt?: string;
  @IsOptional() @IsString() @MaxLength(180) location?: string;
  @IsOptional() @IsString() @MaxLength(4000) minutes?: string;
}

/** Legacy excuses do not retain whether the original record was absent or late. */
export class DeleteExcuseDto {
  @IsOptional() @IsIn([AttendanceStatus.ABSENT, AttendanceStatus.LATE])
  restoreStatus?: 'ABSENT' | 'LATE';
}
