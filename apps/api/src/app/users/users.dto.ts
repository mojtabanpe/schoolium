import { IsString, MaxLength, MinLength } from 'class-validator';

export class ChangePasswordDto {
  @IsString() @MaxLength(200) currentPassword!: string;
  // The floor matches `UsersService.create` — one rule for what counts as a password,
  // whoever sets it.
  @IsString() @MinLength(8) @MaxLength(200) newPassword!: string;
}

/** A super admin setting someone else's password: no current password to prove. */
export class SetPasswordDto {
  @IsString() @MinLength(8) @MaxLength(200) newPassword!: string;
}
