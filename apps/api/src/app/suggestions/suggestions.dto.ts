import { IsBoolean, IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { IsRecordId } from '../validation/is-record-id';
import { SuggestionCategory, SuggestionStatus } from '../../generated/prisma/enums';

export class SuggestionDto {
  @IsOptional() @IsRecordId() recipientId?: string;
  @IsEnum(SuggestionCategory) category!: SuggestionCategory;
  @IsString() @MaxLength(180) title!: string;
  @IsString() @MaxLength(8000) body!: string;
  /** Ignored since P14-3 — accepted only so an old client's request still validates. */
  @IsOptional() @IsBoolean() isAnonymous?: boolean;
}

export class HandleSuggestionDto {
  @IsEnum(SuggestionStatus) status!: SuggestionStatus;
  @IsOptional() @IsString() @MaxLength(8000) response?: string;
}
