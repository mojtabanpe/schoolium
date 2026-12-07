import { IsBoolean, IsDateString, IsEnum, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';
import { BillingItemKind, BillingItemStatus } from '../../generated/prisma/enums';

/** A ceiling that is absurd for a website invoice but well inside DECIMAL(14,2). */
const MAX_AMOUNT = 1_000_000_000_000;

export class UnlockBillingDto {
  @IsString() @MinLength(1) @MaxLength(200) password!: string;
}

export class BillingItemDto {
  @IsString() @MinLength(1) @MaxLength(180) title!: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string | null;
  @IsEnum(BillingItemKind) kind!: BillingItemKind;
  @IsNumber() @Min(0) @Max(MAX_AMOUNT) amount!: number;
  @IsOptional() @IsDateString() dueDate?: string | null;
  @IsEnum(BillingItemStatus) status!: BillingItemStatus;
  @IsOptional() @IsInt() @Min(0) @Max(9999) sortOrder?: number;
}

export class BillingPaymentDto {
  /** Null is meaningful: an on-account payment that maps to no single line. */
  @IsOptional() @IsUUID() itemId?: string | null;
  @IsNumber() @Min(0) @Max(MAX_AMOUNT) amount!: number;
  @IsDateString() paidAt!: string;
  @IsOptional() @IsString() @MaxLength(60) method?: string | null;
  @IsOptional() @IsString() @MaxLength(120) reference?: string | null;
  @IsOptional() @IsString() @MaxLength(2000) note?: string | null;
}

export class BillingSubscriptionDto {
  @IsString() @MinLength(1) @MaxLength(180) title!: string;
  @IsNumber() @Min(0) @Max(MAX_AMOUNT) amount!: number;
  @IsInt() @Min(1) @Max(120) periodMonths!: number;
  @IsOptional() @IsDateString() nextDueDate?: string | null;
  @IsOptional() @IsString() @MaxLength(2000) note?: string | null;
  @IsBoolean() isActive!: boolean;
}
