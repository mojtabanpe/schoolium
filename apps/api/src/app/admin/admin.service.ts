import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Role, SchoolRole } from '../../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Platform administration (SUPER_ADMIN only, enforced by the controller):
 * privileged platform roles and school memberships are granted here — never
 * through public registration.
 */
@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  async setUserRole(actorId: string, userId: string, role: Role) {
    if (actorId === userId) {
      throw new BadRequestException('نقش خودتان را نمی‌توانید تغییر دهید');
    }
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('کاربر یافت نشد');
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { role },
      select: {
        id: true,
        username: true,
        displayName: true,
        role: true,
      },
    });
    return updated;
  }

  async listMembers(schoolId: string) {
    await this.ensureSchool(schoolId);
    return this.prisma.schoolMembership.findMany({
      where: { schoolId },
      orderBy: { createdAt: 'asc' },
      include: {
        user: {
          select: { id: true, username: true, displayName: true, role: true },
        },
      },
    });
  }

  async upsertMember(schoolId: string, userId: string, schoolRole: SchoolRole) {
    await this.ensureSchool(schoolId);
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('کاربر یافت نشد');
    return this.prisma.schoolMembership.upsert({
      where: { userId_schoolId: { userId, schoolId } },
      update: { schoolRole },
      create: { userId, schoolId, schoolRole },
    });
  }

  async removeMember(schoolId: string, userId: string) {
    const member = await this.prisma.schoolMembership.findUnique({
      where: { userId_schoolId: { userId, schoolId } },
    });
    if (!member) throw new NotFoundException('عضویت یافت نشد');
    await this.prisma.schoolMembership.delete({ where: { id: member.id } });
  }

  private async ensureSchool(schoolId: string) {
    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
    });
    if (!school) throw new NotFoundException('مدرسه یافت نشد');
  }
}
