import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsEnum, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { IsRecordId } from '../validation/is-record-id';
import { ChequeStatus, PaymentMethod } from '../../generated/prisma/enums';

export class TuitionPlanOptionDto {
  @IsString() @MaxLength(80) title!: string;
  @IsNumber() @Min(1) amount!: number;
  /** P7-9: the commercial term, not a number of instalments. See the Prisma model. */
  @IsInt() @Min(1) @Max(60) settlementDurationMonths!: number;
}

export class TuitionPlanDto {
  @IsString() @MaxLength(180) title!: string;
  @IsString() @MaxLength(16) academicYear!: string;
  @IsOptional() @IsRecordId() studyFieldId?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(12) @ValidateNested({ each: true }) @Type(() => TuitionPlanOptionDto)
  options!: TuitionPlanOptionDto[];
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class InvoiceDto {
  @IsRecordId() studentId!: string;
  @IsOptional() @IsUUID() planId?: string;
  @IsString() @MaxLength(180) title!: string;
  @IsNumber() @Min(1) amount!: number;
  @IsDateString() dueDate!: string;
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
}

/**
 * P7-9. Issuance is where the instalment shape is decided: the option says the price
 * and how long the family has to pay it, and this says into how many pieces and how
 * far apart. The two are checked against each other in `FinanceService.issuePlan` —
 * a schedule whose last due date runs past the settlement term is refused.
 */
export class IssuePlanDto {
  @IsUUID() planOptionId!: string;
  @IsRecordId() studentId!: string;
  @IsDateString() firstDueDate!: string;
  @IsInt() @Min(1) @Max(24) installmentCount!: number;
  @IsInt() @Min(1) @Max(24) installmentIntervalMonths!: number;
}

/**
 * P7-11. The cheque covering one instalment. `status` is the audited half: the
 * service stamps or clears `registeredAt`/`registeredById`, so neither appears here.
 */
export class InvoiceChequeDto {
  @IsOptional() @IsString() @MaxLength(64) chequeNumber?: string;
  @IsOptional() @IsString() @MaxLength(120) bankName?: string;
  @IsOptional() @IsDateString() dueDate?: string;
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
}

export class ChequeStatusDto {
  @IsEnum(ChequeStatus) status!: ChequeStatus;
}

export class PaymentDto {
  @IsNumber() @Min(1) amount!: number;
  @IsEnum(PaymentMethod) method!: PaymentMethod;
  @IsDateString() paidAt!: string;
  @IsOptional() @IsString() @MaxLength(120) reference?: string;
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
}
