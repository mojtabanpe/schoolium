import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { IsRecordId } from '../validation/is-record-id';
import { CounselingAppointmentStatus } from '../../generated/prisma/enums';

export class AvailabilitySlotDto {
  /** `Date.getUTCDay()` convention: 0 = Sunday. */
  @IsInt() @Min(0) @Max(6) weekday!: number;
  @IsInt() @Min(0) @Max(1439) startMinute!: number;
  @IsInt() @Min(1) @Max(1440) endMinute!: number;
  @IsOptional() @IsInt() @Min(10) @Max(180) slotMinutes?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class ReplaceAvailabilityDto {
  @IsArray() @ArrayMaxSize(40) @ValidateNested({ each: true }) @Type(() => AvailabilitySlotDto)
  slots!: AvailabilitySlotDto[];
}

export class BookAppointmentDto {
  @IsRecordId() counselorId!: string;
  @IsRecordId() studentId!: string;
  @IsDateString() startsAt!: string;
  @IsOptional() @IsString() @MaxLength(200) topic?: string;
}

export class UpdateAppointmentDto {
  @IsEnum(CounselingAppointmentStatus) status!: CounselingAppointmentStatus;
  @IsOptional() @IsString() @MaxLength(4000) privateNote?: string;
}

export class OpenThreadDto {
  @IsRecordId() counselorId!: string;
  @IsRecordId() studentId!: string;
  @IsString() @MaxLength(180) subject!: string;
  @IsString() @MaxLength(8000) body!: string;
}

export class ThreadMessageDto {
  @IsString() @MaxLength(8000) body!: string;
}
