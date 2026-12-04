import {
  ConflictException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, type JwtSignOptions } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { Role, type User } from '../../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto, RegisterDto } from './dto/auth.dto';
import { hashToken, newFamilyId, randomToken } from './token.util';

export interface PublicUser {
  id: string;
  username: string;
  email: string;
  displayName: string;
  role: Role;
  isDemo: boolean;
}

export interface AuthResult extends PublicUser {
  accessToken: string;
  refreshToken: string;
}

const REUSE_MESSAGE = 'توکن تمدید نامعتبر است';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async register(dto: RegisterDto): Promise<AuthResult> {
    const existing = await this.prisma.user.findFirst({
      where: { OR: [{ email: dto.email }, { username: dto.username }] },
    });
    if (existing) {
      throw new ConflictException(
        'کاربری با این نام‌کاربری یا ایمیل از قبل وجود دارد',
      );
    }
    const passwordHash = await bcrypt.hash(dto.password, 10);
    // Public registration never grants a privileged role: the submitted `role`
    // is ignored and every self-registered user is a STUDENT. Higher roles are
    // set only by a platform SUPER_ADMIN (PATCH /admin/users/:id/role) or seed.
    const user = await this.prisma.user.create({
      data: {
        username: dto.username,
        email: dto.email,
        displayName: dto.displayName,
        passwordHash,
        role: Role.STUDENT,
      },
    });
    return this.issueTokens(user, newFamilyId());
  }

  async login(dto: LoginDto): Promise<AuthResult> {
    const user = await this.prisma.user.findFirst({
      where: { OR: [{ username: dto.identifier }, { email: dto.identifier }] },
    });
    const valid =
      user && (await bcrypt.compare(dto.password, user.passwordHash));
    if (!user || !valid) {
      throw new UnauthorizedException('نام‌کاربری یا رمز عبور نادرست است');
    }
    return this.issueTokens(user, newFamilyId());
  }

  /**
   * Public one-click demo login. Issues tokens only for the fixed demo user
   * (DEMO_USERNAME, seeded with role ADMIN) — no credentials, no role choice,
   * so there is no escalation path. Writes are blocked by DemoReadOnlyGuard.
   */
  async demo(): Promise<AuthResult> {
    const user = await this.prisma.user.findUnique({
      where: { username: this.demoUsername },
    });
    if (!user || !user.isActive) {
      throw new ServiceUnavailableException('دمو در حال حاضر فعال نیست');
    }
    return this.issueTokens(user, newFamilyId());
  }

  private get demoUsername(): string {
    return this.config.get<string>('DEMO_USERNAME') ?? 'demo';
  }

  /**
   * Rotates a refresh token: the presented token is consumed and a new one is minted in the
   * same family. Re-presenting an already-revoked token is treated as theft — the whole family
   * is revoked, forcing re-authentication (reuse detection).
   */
  async refresh(refreshToken: string): Promise<AuthResult> {
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(refreshToken) },
    });
    if (!stored) {
      throw new UnauthorizedException(REUSE_MESSAGE);
    }
    if (stored.revokedAt) {
      // Reuse of a consumed token: revoke every token in this family.
      await this.revokeFamily(stored.familyId);
      throw new UnauthorizedException(REUSE_MESSAGE);
    }
    if (stored.expiresAt.getTime() < Date.now()) {
      throw new UnauthorizedException(REUSE_MESSAGE);
    }

    const user = await this.prisma.user.findUnique({
      where: { id: stored.userId },
    });
    if (!user || !user.isActive) {
      await this.revokeFamily(stored.familyId);
      throw new UnauthorizedException(REUSE_MESSAGE);
    }

    await this.prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    });
    return this.issueTokens(user, stored.familyId);
  }

  /** Revokes the family of the given refresh token (best-effort; unknown tokens are ignored). */
  async logout(refreshToken?: string): Promise<void> {
    if (!refreshToken) return;
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(refreshToken) },
    });
    if (stored) {
      await this.revokeFamily(stored.familyId);
    }
  }

  private async revokeFamily(familyId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private async issueTokens(user: User, familyId: string): Promise<AuthResult> {
    const payload = { sub: user.id, username: user.username, role: user.role };
    const accessToken = await this.jwt.signAsync(payload, {
      secret: this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
      expiresIn: (this.config.get<string>('JWT_ACCESS_TTL') ??
        '15m') as JwtSignOptions['expiresIn'],
    });

    const refreshToken = randomToken();
    const ttlDays = Number(
      this.config.get<string>('REFRESH_TOKEN_TTL_DAYS') ?? 30,
    );
    const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);
    await this.prisma.refreshToken.create({
      data: {
        tokenHash: hashToken(refreshToken),
        userId: user.id,
        familyId,
        expiresAt,
      },
    });

    return {
      id: user.id,
      username: user.username,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      isDemo: user.username === this.demoUsername,
      accessToken,
      refreshToken,
    };
  }
}
