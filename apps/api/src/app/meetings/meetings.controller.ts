import { BadRequestException, Body, Controller, Get, Param, Post, Req, Res, StreamableFile, UnauthorizedException, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { memoryStorage } from 'multer';
import { AttendanceStatus, Role } from '../../generated/prisma/enums';
import { Roles } from '../auth/auth.decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../auth/optional-jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { RoomMetricsService, RoomQualityReport } from '../metrics/room-metrics.service';
import { MODERATION_ACTIONS, MeetingsService, type ModerationAction } from './meetings.service';

interface HeaderResponse {
  setHeader(name: string, value: string): void;
}

@Controller('meetings')
export class MeetingsController {
  constructor(
    private readonly meetings: MeetingsService,
    private readonly roomMetrics: RoomMetricsService,
  ) {}

  /**
   * Optional auth on purpose: a student arrives with a JWT and is recognised,
   * a webinar guest arrives with a passcode. Both end up in the same room.
   */
  @Post('join')
  @UseGuards(OptionalJwtAuthGuard)
  join(
    @Body() body: { slug?: string; passcode?: string; displayName?: string },
    @Req() request: AuthenticatedRequest & Request,
  ) {
    const ip = request.ip ?? request.socket?.remoteAddress ?? 'unknown';
    return this.meetings.join(body, request.user ?? null, ip);
  }

  @Post('sessions/:id/leave')
  @UseGuards(OptionalJwtAuthGuard)
  leave(
    @Param('id') id: string,
    @Body() body: { release?: boolean } | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.meetings.endSession(id, request.user ?? null, body?.release === true);
  }

  /**
   * Quality beacon from the room client, every 30s while connected. Aggregated
   * into low-cardinality metrics (no slug, no user id as a label), so it costs
   * one in-memory upsert and never touches the database — RoomKit's own stats
   * are the per-room truth, these are Gam's aggregate.
   */
  @Post(':slug/quality')
  @UseGuards(JwtAuthGuard)
  quality(
    @Param('slug') slug: string,
    @Body() body: RoomQualityReport,
    @Req() request: AuthenticatedRequest,
  ) {
    if (!request.user) throw new UnauthorizedException();
    this.roomMetrics.receive(slug, request.user.id, body ?? {});
    return { ok: true };
  }

  @Get(':slug/participants')
  @UseGuards(JwtAuthGuard)
  participants(@Param('slug') slug: string, @Req() request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return this.meetings.participants(slug, request.user);
  }

  @Post(':slug/ban')
  @UseGuards(JwtAuthGuard)
  ban(@Param('slug') slug: string, @Body() body: { identity?: string }, @Req() request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return this.meetings.ban(slug, String(body.identity ?? ''), request.user);
  }

  @Get(':slug/banned')
  @UseGuards(JwtAuthGuard)
  banned(@Param('slug') slug: string, @Req() request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return this.meetings.banned(slug, request.user);
  }

  @Post(':slug/unban')
  @UseGuards(JwtAuthGuard)
  unban(@Param('slug') slug: string, @Body() body: { identity?: string }, @Req() request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return this.meetings.unban(slug, String(body.identity ?? ''), request.user);
  }

  /** Host-only, and the same 100MB ceiling the rest of the app uploads under. */
  @Post(':slug/files')
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(FileInterceptor('file', {
    limits: { fileSize: 100 * 1024 * 1024 },
    storage: memoryStorage(),
  }))
  addFile(
    @Param('slug') slug: string,
    @UploadedFile() file: Express.Multer.File,
    @Body() body: { allowDownload?: string },
    @Req() request: AuthenticatedRequest,
  ) {
    if (!request.user) throw new UnauthorizedException();
    // multipart carries strings, so anything but an explicit "false" means allowed
    return this.meetings.addFile(slug, file, body.allowDownload !== 'false', request.user);
  }

  /** The lesson archive: files from every meeting the caller is entitled to. */
  @Get('files/archive')
  @UseGuards(JwtAuthGuard)
  fileArchive(@Req() request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return this.meetings.fileArchive(request.user);
  }

  @Post(':slug/files/list')
  @UseGuards(OptionalJwtAuthGuard)
  files(
    @Param('slug') slug: string,
    @Body() body: { sessionId?: string },
    @Req() request: AuthenticatedRequest,
  ) {
    return this.meetings.files(slug, String(body.sessionId ?? ''), request.user ?? null);
  }

  /**
   * The bytes come back over a POST so the session id travels in the body — a
   * credential in a query string ends up in logs and history.
   */
  @Post('files/:id/content')
  @UseGuards(OptionalJwtAuthGuard)
  async fileContent(
    @Param('id') id: string,
    @Body() body: { sessionId?: string },
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: HeaderResponse,
  ) {
    const file = await this.meetings.fileContent(id, String(body.sessionId ?? ''), request.user ?? null);
    response.setHeader('Content-Type', file.mime);
    // the type is allow-listed on the way in; this stops a browser overruling it
    response.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(file.stream);
  }

  @Post('files/:id/update')
  @UseGuards(JwtAuthGuard)
  updateFile(
    @Param('id') id: string,
    @Body() body: { allowDownload?: boolean },
    @Req() request: AuthenticatedRequest,
  ) {
    if (!request.user) throw new UnauthorizedException();
    return this.meetings.updateFile(id, body, request.user);
  }

  @Post('files/:id/delete')
  @UseGuards(JwtAuthGuard)
  deleteFile(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return this.meetings.deleteFile(id, request.user);
  }

  /**
   * No JWT guard: a webinar guest has no account. The session id issued at join
   * is what proves they are in the room — see `requireSession`.
   */
  @Post(':slug/messages')
  postMessage(@Param('slug') slug: string, @Body() body: { sessionId?: string; text?: string }) {
    return this.meetings.postMessage(slug, String(body.sessionId ?? ''), String(body.text ?? ''));
  }

  @Post(':slug/messages/list')
  messages(@Param('slug') slug: string, @Body() body: { sessionId?: string }) {
    return this.meetings.messages(slug, String(body.sessionId ?? ''));
  }

  @Post(':slug/grant')
  myGrant(@Param('slug') slug: string, @Body() body: { sessionId?: string }) {
    return this.meetings.myGrant(slug, String(body.sessionId ?? ''));
  }

  @Post(':slug/hosts')
  hosts(@Param('slug') slug: string, @Body() body: { sessionId?: string }) {
    return this.meetings.hosts(slug, String(body.sessionId ?? ''));
  }

  @Post('messages/:id/delete')
  @UseGuards(JwtAuthGuard)
  deleteMessage(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return this.meetings.deleteMessage(id, request.user);
  }

  @Post(':slug/moderate')
  @UseGuards(JwtAuthGuard)
  moderate(
    @Param('slug') slug: string,
    @Body() body: { identity?: string; action?: ModerationAction },
    @Req() request: AuthenticatedRequest,
  ) {
    if (!request.user) throw new UnauthorizedException();
    const action = body.action ?? 'mute';
    if (!MODERATION_ACTIONS.includes(action)) throw new BadRequestException('این کار شناخته نشد.');
    return this.meetings.moderate(slug, String(body.identity ?? ''), action, request.user);
  }

  /** Live and upcoming class sessions for the caller's own panel. */
  @Get('mine')
  @UseGuards(JwtAuthGuard)
  mine(@Req() request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return this.meetings.myClassSessions(request.user);
  }

  /** Read-only post-class reports for ended sessions (staff and admins only). */
  @Get('reports')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.TEACHER, Role.STAFF)
  reports(@Req() request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return this.meetings.classReports(request.user);
  }

  /** Read-only post-class report for one meeting (staff and admins only). */
  @Get(':slug/report')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.TEACHER, Role.STAFF)
  report(@Param('slug') slug: string, @Req() request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return this.meetings.classReport(slug, request.user);
  }

  /** The archive a student, parent or teacher may see. */
  @Get('recordings')
  @UseGuards(JwtAuthGuard)
  recordings(@Req() request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return this.meetings.recordings(request.user);
  }

  @Post('recordings/:id/delete')
  @UseGuards(JwtAuthGuard)
  deleteRecording(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return this.meetings.deleteRecording(id, request.user);
  }

  @Post(':slug/recordings')
  @UseGuards(JwtAuthGuard)
  recording(
    @Param('slug') slug: string,
    @Body() body: { action?: 'start' | 'stop' | 'list' },
    @Req() request: AuthenticatedRequest,
  ) {
    if (!request.user) throw new UnauthorizedException();
    return this.meetings.recording(slug, body.action ?? 'list', request.user);
  }

  @Post(':slug/attendance/preview')
  @UseGuards(JwtAuthGuard)
  attendancePreview(@Param('slug') slug: string, @Req() request: AuthenticatedRequest, @Body() body?: { periodId?: string }) {
    if (!request.user) throw new UnauthorizedException();
    return this.meetings.attendancePreview(slug, request.user, body?.periodId);
  }

  @Post(':slug/attendance')
  @UseGuards(JwtAuthGuard)
  attendance(@Param('slug') slug: string, @Body() body: { records?: { studentId: string; status: AttendanceStatus }[]; periodId?: string }, @Req() request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return this.meetings.syncAttendance(slug, request.user, body.records, body.periodId);
  }

  @Post('admin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  admin(@Body() body: Record<string, unknown>, @Req() request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return this.meetings.admin(body, request.user);
  }
}
