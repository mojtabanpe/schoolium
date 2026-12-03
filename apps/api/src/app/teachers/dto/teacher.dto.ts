import { IsOptional, IsString, MaxLength } from 'class-validator';

export class CreateTeacherDto {
  @IsString()
  schoolId!: string;

  @IsString()
  @MaxLength(120)
  fullName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  nationalId?: string;
}
