import { Body, Controller, Delete, Get, NotFoundException, Param, Post, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Permissions } from '../auth/auth.decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from '../auth/roles.guard';
import { RECORD_ID_PATTERN } from '../validation/is-record-id';
import { SendMessageDto } from './messages.dto';
import { MessagesService } from './messages.service';

/** `manage_messages` is what every role holds to mean "may use messaging" (see data.service). */
@Controller('messages')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Permissions('manage_messages')
export class MessagesController {
  constructor(private readonly messages: MessagesService) {}

  private user(request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return request.user;
  }

  @Get('recipients')
  recipients(@Req() request: AuthenticatedRequest) {
    return this.messages.recipients(this.user(request));
  }

  @Get('threads')
  threads(@Req() request: AuthenticatedRequest) {
    return this.messages.threads(this.user(request));
  }

  @Get('threads/:threadId')
  thread(@Param('threadId') threadId: string, @Req() request: AuthenticatedRequest) {
    if (!RECORD_ID_PATTERN.test(threadId)) throw new NotFoundException('گفتگو پیدا نشد');
    return this.messages.thread(threadId, this.user(request));
  }

  @Post()
  send(@Body() body: SendMessageDto, @Req() request: AuthenticatedRequest) {
    return this.messages.send(body.body, body.threadId, body.recipientId, this.user(request));
  }

  /**
   * P13-1. Deleting is a school admin's, and the service says so rather than a guard:
   * the read routes above are open to every role that may message at all, and the
   * class-level `@Permissions` cannot be narrowed per route without re-declaring it.
   */
  @Delete('threads/:threadId')
  removeThread(@Param('threadId') threadId: string, @Req() request: AuthenticatedRequest) {
    if (!RECORD_ID_PATTERN.test(threadId)) throw new NotFoundException('گفتگو پیدا نشد');
    return this.messages.removeThread(threadId, this.user(request));
  }

  @Delete(':id')
  remove(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    if (!RECORD_ID_PATTERN.test(id)) throw new NotFoundException('پیام پیدا نشد');
    return this.messages.remove(id, this.user(request));
  }
}
