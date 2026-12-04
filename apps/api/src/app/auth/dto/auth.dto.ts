import {
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Role } from '../../../generated/prisma/client';

export class LoginDto {
  @IsString()
  @MaxLength(120)
  identifier!: string; // username or email

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password!: string;
}

export class RegisterDto {
  @IsString()
  @MaxLength(60)
  @MinLength(3)
  username!: string;

  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password!: string;

  @IsString()
  @MaxLength(120)
  displayName!: string;

  /** Accepted for backward compatibility but IGNORED: registration always creates a STUDENT. */
  @IsOptional()
  @IsEnum(Role)
  role?: Role;
}

export class RefreshDto {
  @IsString()
  @MinLength(1)
  refreshToken!: string;
}
