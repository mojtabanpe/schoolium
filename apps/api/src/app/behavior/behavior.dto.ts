import { IsDateString, IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { IsRecordId } from '../validation/is-record-id';
import { BehaviorReportKind } from '../../generated/prisma/enums';

export class BehaviorReportDto {
  @IsRecordId() studentId!: string;
  @IsEnum(BehaviorReportKind) kind!: BehaviorReportKind;
  @IsString() @MaxLength(180) title!: string;
  @IsString() @MaxLength(8000) body!: string;
  @IsOptional() @IsInt() @Min(1) @Max(5) severity?: number;
  @IsOptional() @IsRecordId() classId?: string;
  @IsDateString() occurredOn!: string;
}

export class UpdateBehaviorReportDto {
  @IsOptional() @IsString() @MaxLength(180) title?: string;
  @IsOptional() @IsString() @MaxLength(8000) body?: string;
  @IsOptional() @IsInt() @Min(1) @Max(5) severity?: number;
}
