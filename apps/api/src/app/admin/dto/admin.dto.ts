import { IsEnum, IsString } from 'class-validator';
import { Role, SchoolRole } from '../../../generated/prisma/client';

export class SetUserRoleDto {
  @IsEnum(Role)
  role!: Role;
}

export class UpsertMembershipDto {
  @IsString()
  userId!: string;

  @IsEnum(SchoolRole)
  schoolRole!: SchoolRole;
}
