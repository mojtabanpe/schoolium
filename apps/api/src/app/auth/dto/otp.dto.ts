import { IsString, Length, Matches } from 'class-validator';

/**
 * The number is validated loosely here and normalised in the service: a family types
 * `+98`, a leading `9`, spaces or Persian digits, and refusing those at the door would
 * read as "this number is not registered". Only the length is bounded, so the column
 * and the provider are never handed something absurd.
 */
export class RequestOtpDto {
  @IsString()
  @Length(10, 20, { message: 'شمارهٔ موبایل معتبر نیست' })
  phone!: string;
}

export class VerifyOtpDto {
  @IsString()
  @Length(10, 20, { message: 'شمارهٔ موبایل معتبر نیست' })
  phone!: string;

  @IsString()
  @Matches(/^\s*\d{6}\s*$/, { message: 'کد باید ۶ رقم باشد' })
  code!: string;
}
