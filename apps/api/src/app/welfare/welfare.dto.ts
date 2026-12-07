import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsEnum, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { IsRecordId } from '../validation/is-record-id';
import { ActivityKind, ConsentStatus } from '../../generated/prisma/enums';

export class ActivityDto {
  @IsEnum(ActivityKind) kind!: ActivityKind;
  @IsString() @MaxLength(180) title!: string;
  @IsOptional() @IsString() @MaxLength(4000) description?: string;
  @IsOptional() @IsString() @MaxLength(200) location?: string;
  @IsDateString() startsAt!: string;
  @IsOptional() @IsDateString() endsAt?: string;
  @IsInt() @Min(1) @Max(1000) capacity!: number;
  @IsOptional() @IsNumber() @Min(0) fee?: number;
  @IsOptional() @IsBoolean() requiresConsent?: boolean;
  @IsOptional() @IsDateString() registrationClosesAt?: string;
  @IsOptional() @IsBoolean() isPublished?: boolean;
}

export class EnrollDto {
  @IsRecordId() studentId!: string;
}

export class ConsentDecisionDto {
  @IsEnum(ConsentStatus) status!: ConsentStatus;
  @IsString() @MaxLength(160) signedName!: string;
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
}

export class BuffetItemDto {
  @IsString() @MaxLength(40) id!: string;
  @IsString() @MaxLength(160) name!: string;
  @IsNumber() @Min(0) price!: number;
}

export class BuffetMenuDto {
  @IsDateString() serveOn!: string;
  @IsDateString() orderCutoffAt!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => BuffetItemDto)
  items!: BuffetItemDto[];
  @IsOptional() @IsBoolean() isPublished?: boolean;
}

export class BuffetOrderDto {
  @IsRecordId() studentId!: string;
  @IsString() @MaxLength(40) itemId!: string;
  @IsInt() @Min(1) @Max(10) quantity!: number;
}
