import { IsDateString, IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { IsRecordId } from '../validation/is-record-id';
import { EnrollmentEventKind } from '../../generated/prisma/enums';

/** P7-1 identity and contact, P7-2 health. One form, one row, one permission. */
export class StudentProfileDto {
  @IsOptional() @IsString() @MaxLength(20) nationalId?: string;
  @IsOptional() @IsDateString() birthDate?: string;
  @IsOptional() @IsString() @MaxLength(120) birthPlace?: string;
  @IsOptional() @IsString() @MaxLength(1000) address?: string;
  @IsOptional() @IsString() @MaxLength(20) postalCode?: string;
  @IsOptional() @IsString() @MaxLength(160) fatherName?: string;
  @IsOptional() @IsString() @MaxLength(32) fatherPhone?: string;
  @IsOptional() @IsString() @MaxLength(120) fatherJob?: string;
  @IsOptional() @IsString() @MaxLength(160) motherName?: string;
  @IsOptional() @IsString() @MaxLength(32) motherPhone?: string;
  @IsOptional() @IsString() @MaxLength(120) motherJob?: string;
  @IsOptional() @IsString() @MaxLength(160) emergencyContactName?: string;
  @IsOptional() @IsString() @MaxLength(32) emergencyContactPhone?: string;
  @IsOptional() @IsString() @MaxLength(80) emergencyRelation?: string;
  @IsOptional() @IsString() @MaxLength(8) bloodType?: string;
  @IsOptional() @IsString() @MaxLength(2000) allergies?: string;
  @IsOptional() @IsString() @MaxLength(2000) chronicConditions?: string;
  @IsOptional() @IsString() @MaxLength(2000) medications?: string;
  @IsOptional() @IsString() @MaxLength(2000) healthNote?: string;
  @IsOptional() @IsString() @MaxLength(40) insuranceNumber?: string;
}

export class EnrollmentEventDto {
  @IsEnum(EnrollmentEventKind) kind!: EnrollmentEventKind;
  @IsOptional() @IsString() @MaxLength(16) academicYear?: string;
  @IsOptional() @IsRecordId() classId?: string;
  @IsOptional() @IsString() @MaxLength(200) otherSchool?: string;
  @IsDateString() occurredOn!: string;
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
}
