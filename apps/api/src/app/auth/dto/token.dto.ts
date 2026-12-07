import { IsString, MinLength } from 'class-validator';

export class TokenDto {
  @IsString()
  @MinLength(20)
  refreshToken!: string;
}
