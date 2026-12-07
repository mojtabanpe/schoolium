import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsEnum, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { IsRecordId } from '../validation/is-record-id';
import { ExamKind, QuestionKind } from '../../generated/prisma/enums';

export class QuestionBankDto {
  @IsString() @MaxLength(160) title!: string;
  @IsOptional() @IsRecordId() subjectId?: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
}

export class QuestionOptionDto {
  @IsString() @MaxLength(40) id!: string;
  @IsString() @MaxLength(500) text!: string;
}

export class QuestionDto {
  @IsEnum(QuestionKind) kind!: QuestionKind;
  @IsString() @MaxLength(4000) text!: string;
  @IsOptional() @IsArray() @ArrayMaxSize(8) @ValidateNested({ each: true }) @Type(() => QuestionOptionDto)
  options?: QuestionOptionDto[];
  @IsOptional() @IsString() @MaxLength(40) correctOptionId?: string;
  @IsOptional() @IsString() @MaxLength(2000) answerNote?: string;
  @IsOptional() @IsString() @MaxLength(120) topic?: string;
  @IsOptional() @IsNumber() @Min(0.25) @Max(100) defaultPoints?: number;
}

export class ExamQuestionDto {
  @IsUUID() questionId!: string;
  @IsOptional() @IsNumber() @Min(0.25) @Max(100) points?: number;
}

export class ExamDto {
  @IsOptional() @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => ExamQuestionDto)
  questions?: ExamQuestionDto[];
  @IsOptional() @IsEnum(ExamKind) kind?: ExamKind;
  @IsString() @MaxLength(180) title!: string;
  @IsOptional() @IsRecordId() classId?: string;
  /** A joint exam: every class sitting the same paper. */
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @IsRecordId({ each: true }) classIds?: string[];
  @IsOptional() @IsRecordId() subjectId?: string;
  @IsOptional() @IsDateString() scheduledAt?: string;
  @IsOptional() @IsInt() @Min(1) @Max(600) durationMinutes?: number;
  /** The full mark of a paper set as a file; question papers add up their own points. */
  @IsOptional() @IsNumber() @Min(0.25) @Max(1000) totalPoints?: number;
  @IsOptional() @IsBoolean() isPublished?: boolean;
}

export class SetExamQuestionsDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => ExamQuestionDto)
  questions!: ExamQuestionDto[];
}

export class AnswerDto {
  @IsUUID() examQuestionId!: string;
  @IsOptional() @IsString() @MaxLength(40) selectedOptionId?: string;
  @IsOptional() @IsString() @MaxLength(20000) text?: string;
}

export class SubmitAttemptDto {
  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => AnswerDto)
  answers!: AnswerDto[];
}

export class MarkAnswerDto {
  @IsUUID() answerId!: string;
  @IsNumber() @Min(0) @Max(100) score!: number;
  @IsOptional() @IsString() @MaxLength(2000) comment?: string;
}

export class MarkAttemptDto {
  @IsOptional() @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => MarkAnswerDto)
  answers?: MarkAnswerDto[];
  /** The whole mark, for a paper set as a file — it has no answers to mark one by one. */
  @IsOptional() @IsNumber() @Min(0) @Max(1000) score?: number;
  @IsOptional() @IsString() @MaxLength(4000) feedback?: string;
}
