import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { IsRecordId } from '../validation/is-record-id';
import { AttachmentInputDto } from '../attachments/attachments.dto';

export class SubmitAssignmentDto {
  @IsOptional() @IsString() @MaxLength(20000) text?: string;
  /** Replaces the submission's files outright, the same way an excuse's evidence does. */
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => AttachmentInputDto)
  attachments?: AttachmentInputDto[];
}

export class CriterionScoreDto {
  @IsUUID() criterionId!: string;
  @IsNumber() @Min(0) @Max(1000) score!: number;
  @IsOptional() @IsString() @MaxLength(1000) comment?: string;
}

export class GradeSubmissionDto {
  @IsOptional() @IsNumber() @Min(0) @Max(1000) score?: number;
  @IsOptional() @IsNumber() @Min(0.01) @Max(1000) maxScore?: number;
  @IsOptional() @IsString() @MaxLength(4000) feedback?: string;
  /** Present for a rubric grade; `score` is then computed from these, not trusted. */
  @IsOptional() @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => CriterionScoreDto)
  criteria?: CriterionScoreDto[];
}

export class RubricCriterionDto {
  @IsString() @MaxLength(160) title!: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @IsNumber() @Min(0.01) @Max(1000) maxScore!: number;
  @IsInt() @Min(0) @Max(100) sortOrder!: number;
}

export class RubricDto {
  @IsString() @MaxLength(160) title!: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @IsOptional() @IsRecordId() subjectId?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => RubricCriterionDto)
  criteria!: RubricCriterionDto[];
}

export class AttachRubricDto {
  @IsUUID() rubricId!: string;
}
