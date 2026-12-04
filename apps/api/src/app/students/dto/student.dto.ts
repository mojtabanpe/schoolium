import { IsOptional, IsString, MaxLength } from 'class-validator';

export class CreateStudentDto {
  @IsString()
  schoolId!: string;

  @IsString()
  @MaxLength(120)
  fullName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  gradeLevel?: string;
}

export class UpdateStudentDto {
  @IsOptional()
  @IsString()
  schoolId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  fullName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  gradeLevel?: string;
}
