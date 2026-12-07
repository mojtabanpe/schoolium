import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { Role, SuggestionCategory, SuggestionStatus } from '../../generated/prisma/enums';
import type { AuthenticatedUser } from '../auth/auth.types';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { SUGGESTIONS_PERMISSION, SuggestionsService } from './suggestions.service';

const handler: AuthenticatedUser = { id: 'h1', role: Role.ADMIN, permissions: [SUGGESTIONS_PERMISSION] } as AuthenticatedUser;
const author: AuthenticatedUser = { id: 'p1', role: Role.PARENT, permissions: [] } as AuthenticatedUser;

describe('SuggestionsService', () => {
  let service: SuggestionsService;
  let prisma: Record<string, Record<string, jest.Mock>>;
  let notifications: { publish: jest.Mock };

  const row = (extra: Record<string, unknown> = {}) => ({
    id: 'sg1',
    category: SuggestionCategory.FACILITIES,
    title: 'نور کلاس',
    isAnonymous: true,
    authorId: 'p1',
    author: { id: 'p1', fullName: 'مادر علی', role: Role.PARENT },
    approvedAt: new Date(),
    recipientId: 't1',
    status: SuggestionStatus.NEW,
    response: null,
    respondedAt: null,
    createdAt: new Date('2026-08-01T00:00:00.000Z'),
    ...extra,
  });

  beforeEach(async () => {
    prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ isActive: true }),
        findMany: jest.fn().mockResolvedValue([{ id: 't1', fullName: 'آقای معلم', role: Role.TEACHER }]),
      },
      appRecord: { findMany: jest.fn().mockResolvedValue([]) },
      weeklyScheduleEntry: { findMany: jest.fn().mockResolvedValue([]) },
      classSubject: { findMany: jest.fn().mockResolvedValue([]) },
      suggestion: {
        findMany: jest.fn().mockResolvedValue([row()]),
        findUnique: jest.fn().mockResolvedValue(row()),
        create: jest.fn().mockResolvedValue({ id: 'sg1' }),
        update: jest.fn().mockResolvedValue({ id: 'sg1' }),
      },
    };
    notifications = { publish: jest.fn() };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SuggestionsService,
        { provide: PrismaService, useValue: prisma },
        { provide: NotificationsService, useValue: notifications },
      ],
    }).compile();
    service = module.get(SuggestionsService);
  });

  it('keeps directed messages pending and rejects inactive or self recipients', async () => {
    const body = { category: SuggestionCategory.OTHER, title: 'پیام', body: 'متن', recipientId: 't1' };
    await service.create(body, author);
    expect(notifications.publish).not.toHaveBeenCalled();
    expect(prisma['suggestion']['create']).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ recipientId: 't1', authorId: author.id }) }));
    await expect(service.create({ ...body, recipientId: author.id }, author)).rejects.toBeInstanceOf(BadRequestException);
    prisma['user']['findUnique'].mockResolvedValue(null);
    await expect(service.create(body, author)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('offers a family only their own teachers and the office, and refuses anyone else', async () => {
    await service.recipients(author);
    expect(prisma['user']['findMany'].mock.calls[0][0].where).toMatchObject({
      OR: [
        { role: { in: [Role.ADMIN, Role.SUPER_ADMIN, Role.STAFF] } },
        { role: Role.TEACHER, id: { in: [] } },
      ],
    });
    // A classmate is not in that list, so a guessed id is refused rather than filed.
    await expect(
      service.create(
        { category: SuggestionCategory.OTHER, title: 'پیام', body: 'متن', recipientId: 's9' },
        author,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('shows administrators the author of anonymous suggestions', async () => {
    const [item] = await service.list({}, handler);
    expect(item.author).toMatchObject({ id: 'p1' });
    expect(item.authorId).toBe('p1');
  });

  it('still shows authors their own anonymous suggestion', async () => {
    const [item] = await service.list({}, author);
    expect(item.author).toMatchObject({ id: 'p1' });
    expect(prisma['suggestion']['findMany'].mock.calls[0][0].where).toMatchObject({ OR: expect.arrayContaining([{ authorId: 'p1' }]) });
  });

  it('hides anonymous identity from the destination and scopes its list to approved messages', async () => {
    const recipient = { ...author, id: 't1', role: Role.TEACHER };
    const [item] = await service.list({}, recipient);
    expect(item.author).toBeNull();
    expect(item.authorId).toBeNull();
    expect(prisma['suggestion']['findMany']).toHaveBeenCalledWith(expect.objectContaining({ where: {
      OR: [{ authorId: 't1' }, { recipientId: 't1', approvedAt: { not: null } }],
    } }));
    const updated = await service.handle('sg1', { status: SuggestionStatus.ANSWERED, response: 'پاسخ' }, recipient);
    expect(updated.authorId).toBeNull();
  });

  it('requires approval before responding, even for administrators', async () => {
    prisma['suggestion']['findUnique'].mockResolvedValue(row({ approvedAt: null }));
    await expect(service.handle('sg1', { status: SuggestionStatus.ANSWERED, response: 'x' }, handler)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.handle('sg1', { status: SuggestionStatus.ANSWERED, response: 'x' }, { ...author, id: 't1' })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('allows only administrators to approve and only then notifies the destination', async () => {
    await expect(service.approve('sg1', author)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma['suggestion']['update']).not.toHaveBeenCalled();
    await service.approve('sg1', handler);
    expect(prisma['suggestion']['update']).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ approvedById: 'h1' }) }));
    expect(notifications.publish).toHaveBeenCalledWith(expect.objectContaining({ userId: 't1', type: 'suggestion.approved' }));
  });

  it('refuses to answer or reject without a written response', async () => {
    await expect(service.handle('sg1', { status: SuggestionStatus.ANSWERED }, handler)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.handle('sg1', { status: SuggestionStatus.IN_REVIEW }, handler)).resolves.toBeDefined();
  });

  it('stamps the response clock once and delivers the reply even when anonymous', async () => {
    await service.handle('sg1', { status: SuggestionStatus.ANSWERED, response: 'انجام شد' }, handler);
    expect(prisma['suggestion']['update'].mock.calls[0][0].data.respondedAt).toBeInstanceOf(Date);
    expect(notifications.publish).toHaveBeenCalledWith(expect.objectContaining({ userId: 'p1' }));

    const already = new Date('2026-08-02T00:00:00.000Z');
    prisma['suggestion']['findUnique'].mockResolvedValue(row({ status: SuggestionStatus.ANSWERED, response: 'x', respondedAt: already }));
    await service.handle('sg1', { status: SuggestionStatus.ANSWERED, response: 'اصلاح پاسخ' }, handler);
    expect(prisma['suggestion']['update'].mock.calls[1][0].data.respondedAt).toBe(already);
  });

  it('reports how long families waited for an answer', async () => {
    prisma['suggestion']['findMany'].mockResolvedValue([
      { category: SuggestionCategory.WELFARE, status: SuggestionStatus.ANSWERED, createdAt: new Date('2026-08-01T00:00:00.000Z'), respondedAt: new Date('2026-08-02T12:00:00.000Z') },
      { category: SuggestionCategory.WELFARE, status: SuggestionStatus.NEW, createdAt: new Date('2026-08-01T00:00:00.000Z'), respondedAt: null },
    ]);
    await expect(service.stats()).resolves.toMatchObject({ total: 2, open: 1, answered: 1, averageResponseHours: 36 });
  });
});
