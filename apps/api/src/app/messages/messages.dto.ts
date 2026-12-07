import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { IsRecordId } from '../validation/is-record-id';

export class SendMessageDto {
  @IsString() @MinLength(1) @MaxLength(4000) body!: string;
  /** omitted to start a new conversation */
  @IsOptional() @IsRecordId() threadId?: string;
  /** who a new conversation is for; a family may leave it empty to write to the office */
  @IsOptional() @IsRecordId() recipientId?: string;
}
