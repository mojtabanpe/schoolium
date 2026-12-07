import { Body, Controller, Get, Ip, Post, Req, UseGuards } from '@nestjs/common';
import { AuthService } from './auth.service';
import type { AuthenticatedUser } from './auth.types';
import { LoginDto } from './dto/login.dto';
import { RequestOtpDto, VerifyOtpDto } from './dto/otp.dto';
import { TokenDto } from './dto/token.dto';
import { JwtAuthGuard } from './jwt-auth.guard';
import { OtpService } from './otp.service';

interface AuthenticatedRequest {
  user: AuthenticatedUser;
}

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly otp: OtpService,
  ) {}

  @Post('login')
  login(@Body() body: LoginDto) {
    return this.auth.login(body.identifier, body.password);
  }

  @Post('demo')
  demo() {
    return this.auth.loginDemo();
  }

  /**
   * P13-8. Ask for a login code, and log in with it. Both are in the `auth` throttler
   * bucket (`throttling.ts`) on top of the per-number limits in `OtpService`: the
   * number is rate-limited there, the caller's address here.
   */
  @Post('otp/request')
  requestOtp(@Body() body: RequestOtpDto, @Ip() ip: string) {
    return this.otp.request(body.phone, ip);
  }

  @Post('otp/verify')
  verifyOtp(@Body() body: VerifyOtpDto, @Ip() ip: string) {
    return this.otp.verify(body.phone, body.code, ip);
  }

  @Post('refresh')
  refresh(@Body() body: TokenDto) {
    return this.auth.refresh(body.refreshToken);
  }

  @Post('logout')
  async logout(@Body() body: TokenDto) {
    await this.auth.logout(body.refreshToken);
    return { success: true };
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  me(@Req() request: AuthenticatedRequest) {
    return request.user;
  }
}
