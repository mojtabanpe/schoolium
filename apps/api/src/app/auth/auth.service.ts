import { createHash, randomUUID } from 'node:crypto';
import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, type JwtSignOptions } from '@nestjs/jwt';
import { compare } from 'bcryptjs';
import { Role } from '../../generated/prisma/enums';
import type { User } from '../../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type {
  AccessTokenPayload,
  AuthenticatedUser,
  RefreshTokenPayload,
} from './auth.types';

const durationPattern = /^(\d+)(s|m|h|d)$/;
const durationMultipliers = {
  s: 1_000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
} as const;

function durationToMilliseconds(value: string): number {
  const match = durationPattern.exec(value);
  if (!match) throw new Error(`Unsupported duration: ${value}`);
  const amount = Number(match[1]);
  const unit = match[2] as keyof typeof durationMultipliers;
  return amount * durationMultipliers[unit];
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async login(identifier: string, password: string) {
    const normalized = identifier.trim().toLowerCase();
    const user = await this.prisma.user.findFirst({
      where: { OR: [{ email: normalized }, { username: normalized }] },
    });
    if (
      !user?.isActive ||
      user.isDemo ||
      !(await compare(password, user.passwordHash))
    ) {
      throw new UnauthorizedException('نام کاربری یا رمز عبور نادرست است');
    }

    return this.loginAs(user);
  }

  async loginDemo() {
    const user = await this.prisma.user.findFirst({
      where: { isDemo: true, isActive: true },
      orderBy: { createdAt: 'asc' },
    });
    if (!user) {
      throw new NotFoundException('حساب دموی فعال یافت نشد');
    }
    return this.loginAs(user);
  }

  /**
   * Issue a session for a user whose identity has already been established by some
   * other means — today the SMS login code (`OtpService`). It performs no check of
   * its own, so every caller must be sure of who it is handing a session to.
   */
  async loginAs(user: User) {
    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });
    return this.issueTokens(user);
  }

  async refresh(rawToken: string) {
    const payload = await this.verifyRefreshToken(rawToken);
    const session = await this.prisma.refreshToken.findUnique({
      where: { id: payload.sid },
    });
    if (
      !session ||
      session.revokedAt ||
      session.expiresAt <= new Date() ||
      session.tokenHash !== sha256(rawToken)
    ) {
      throw new UnauthorizedException('نشست معتبر نیست');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
    });
    if (!user?.isActive || user.tokenVersion !== payload.tokenVersion) {
      throw new UnauthorizedException('حساب کاربری معتبر نیست');
    }

    await this.prisma.refreshToken.update({
      where: { id: session.id },
      data: { revokedAt: new Date() },
    });
    return this.issueTokens(user);
  }

  async logout(rawToken: string): Promise<void> {
    const payload = await this.verifyRefreshToken(rawToken);
    await this.prisma.refreshToken.updateMany({
      where: {
        id: payload.sid,
        userId: payload.sub,
        tokenHash: sha256(rawToken),
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });
  }

  async validateAccessUser(
    payload: AccessTokenPayload,
  ): Promise<AuthenticatedUser> {
    if (payload.type !== 'access') throw new UnauthorizedException();
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
    });
    if (!user?.isActive || user.tokenVersion !== payload.tokenVersion) {
      throw new UnauthorizedException();
    }
    const [permissions, schoolId] = await Promise.all([
      this.getPermissions(user),
      this.getSchoolId(user.id),
    ]);
    return this.toAuthenticatedUser(user, permissions, schoolId);
  }

  private async issueTokens(user: User) {
    const [permissions, schoolId] = await Promise.all([
      this.getPermissions(user),
      this.getSchoolId(user.id),
    ]);
    const accessPayload: AccessTokenPayload = {
      sub: user.id,
      username: user.username,
      role: user.role,
      permissions,
      tokenVersion: user.tokenVersion,
      schoolId,
      isDemo: Boolean(user.isDemo),
      type: 'access',
    };
    const accessTtl = this.config.getOrThrow<string>('JWT_ACCESS_TTL');
    const refreshTtl = this.config.getOrThrow<string>('JWT_REFRESH_TTL');
    const sessionId = randomUUID();
    const refreshPayload: RefreshTokenPayload = {
      sub: user.id,
      sid: sessionId,
      tokenVersion: user.tokenVersion,
      type: 'refresh',
    };

    const [accessToken, refreshToken] = await Promise.all([
      this.jwt.signAsync(accessPayload, {
        secret: this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
        expiresIn: accessTtl as JwtSignOptions['expiresIn'],
      }),
      this.jwt.signAsync(refreshPayload, {
        secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
        expiresIn: refreshTtl as JwtSignOptions['expiresIn'],
      }),
    ]);

    await this.prisma.refreshToken.create({
      data: {
        id: sessionId,
        userId: user.id,
        tokenHash: sha256(refreshToken),
        expiresAt: new Date(Date.now() + durationToMilliseconds(refreshTtl)),
      },
    });

    return {
      accessToken,
      refreshToken,
      user: this.toAuthenticatedUser(user, permissions, schoolId),
    };
  }

  private async verifyRefreshToken(
    rawToken: string,
  ): Promise<RefreshTokenPayload> {
    try {
      const payload = await this.jwt.verifyAsync<RefreshTokenPayload>(
        rawToken,
        {
          secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
        },
      );
      if (payload.type !== 'refresh') throw new Error('Wrong token type');
      return payload;
    } catch {
      throw new UnauthorizedException('توکن تازه‌سازی معتبر نیست');
    }
  }

  private async getPermissions(user: User): Promise<string[]> {
    if (user.role === Role.SUPER_ADMIN) {
      const rows = await this.prisma.permission.findMany({
        select: { key: true },
      });
      return rows.map(({ key }) => key);
    }
    const [roleRows, userRows] = await Promise.all([
      this.prisma.rolePermission.findMany({
        where: { role: user.role },
        select: { permissionKey: true },
      }),
      this.prisma.userPermission.findMany({
        where: { userId: user.id },
        select: { permissionKey: true },
      }),
    ]);
    // An admin's permissions are the ones ticked for them on «مدیریت دسترسی‌ها». The
    // ADMIN role grants every permission by default, so adding the two together let an
    // admin given only «اعلانات» reach finance and student files too — the checkboxes
    // decided nothing. An admin nobody has configured keeps the role default, so no
    // existing account is locked out. Other roles still add the two: a teacher made a
    // counsellor keeps everything a teacher has.
    const rows =
      user.role === Role.ADMIN && userRows.length
        ? userRows
        : [...roleRows, ...userRows];
    return [...new Set(rows.map(({ permissionKey }) => permissionKey))];
  }

  private async getSchoolId(userId: string): Promise<string | null> {
    const membership = await this.prisma.schoolMembership?.findFirst({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      select: { schoolId: true },
    });
    return membership?.schoolId ?? null;
  }

  private toAuthenticatedUser(
    user: User,
    permissions: string[],
    schoolId: string | null = null,
  ): AuthenticatedUser {
    return {
      id: user.id,
      email: user.email,
      username: user.username,
      fullName: user.fullName,
      role: user.role,
      permissions,
      schoolId,
      isDemo: Boolean(user.isDemo),
    };
  }
}
