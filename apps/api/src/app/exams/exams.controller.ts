import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ExamKind } from '../../generated/prisma/enums';
import { Permissions } from '../auth/auth.decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from '../auth/roles.guard';
import { ExamDto, MarkAttemptDto, QuestionBankDto, QuestionDto, SetExamQuestionsDto, SubmitAttemptDto } from './exams.dto';
import { ExamsService } from './exams.service';

@Controller('exams')
@UseGuards(JwtAuthGuard)
export class ExamsController {
  constructor(private readonly exams: ExamsService) {}

  private user(request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return request.user;
  }

  @Get('banks')
  @UseGuards(PermissionsGuard)
  @Permissions('manage_exams')
  banks() { return this.exams.banks(); }

  @Post('banks')
  @UseGuards(PermissionsGuard)
  @Permissions('manage_exams')
  createBank(@Body() body: QuestionBankDto, @Req() request: AuthenticatedRequest) {
    return this.exams.createBank(body, this.user(request));
  }

  @Get('banks/:bankId/questions')
  @UseGuards(PermissionsGuard)
  @Permissions('manage_exams')
  questions(@Param('bankId', ParseUUIDPipe) bankId: string, @Query('topic') topic?: string) {
    return this.exams.questions(bankId, topic);
  }

  @Post('banks/:bankId/questions')
  @UseGuards(PermissionsGuard)
  @Permissions('manage_exams')
  addQuestion(@Param('bankId', ParseUUIDPipe) bankId: string, @Body() body: QuestionDto, @Req() request: AuthenticatedRequest) {
    return this.exams.addQuestion(bankId, body, this.user(request));
  }

  @Put('questions/:id')
  @UseGuards(PermissionsGuard)
  @Permissions('manage_exams')
  updateQuestion(@Param('id', ParseUUIDPipe) id: string, @Body() body: QuestionDto, @Req() request: AuthenticatedRequest) {
    return this.exams.updateQuestion(id, body, this.user(request));
  }

  @Delete('questions/:id')
  @UseGuards(PermissionsGuard)
  @Permissions('manage_exams')
  deleteQuestion(@Param('id', ParseUUIDPipe) id: string, @Req() request: AuthenticatedRequest) {
    return this.exams.deleteQuestion(id, this.user(request));
  }

  @Delete('banks/:bankId')
  @UseGuards(PermissionsGuard)
  @Permissions('manage_exams')
  deleteBank(@Param('bankId', ParseUUIDPipe) bankId: string, @Req() request: AuthenticatedRequest) {
    return this.exams.deleteBank(bankId, this.user(request));
  }

  /** P2-11 — readable by every role; the service scopes the rows. */
  @Get('calendar')
  calendar(@Query('from') from: string | undefined, @Query('to') to: string | undefined, @Req() request: AuthenticatedRequest) {
    return this.exams.calendar(this.user(request), from, to);
  }

  @Get('attempts/mine')
  myAttempts(@Req() request: AuthenticatedRequest) { return this.exams.myAttempts(this.user(request)); }

  @Get('attempts/:attemptId')
  attempt(@Param('attemptId', ParseUUIDPipe) attemptId: string, @Req() request: AuthenticatedRequest) {
    return this.exams.attempt(attemptId, this.user(request));
  }

  @Put('attempts/:attemptId/mark')
  @UseGuards(PermissionsGuard)
  @Permissions('manage_exams')
  markAttempt(@Param('attemptId', ParseUUIDPipe) attemptId: string, @Body() body: MarkAttemptDto, @Req() request: AuthenticatedRequest) {
    return this.exams.markAttempt(attemptId, body, this.user(request));
  }

  @Get()
  @UseGuards(PermissionsGuard)
  @Permissions('manage_exams')
  list(@Query('classId') classId: string | undefined, @Query('kind') kind: string | undefined, @Req() request: AuthenticatedRequest) {
    return this.exams.exams({ classId, kind: kind && kind in ExamKind ? (kind as ExamKind) : undefined }, this.user(request));
  }

  @Post()
  @UseGuards(PermissionsGuard)
  @Permissions('manage_exams')
  create(@Body() body: ExamDto, @Req() request: AuthenticatedRequest) {
    return this.exams.createExam(body, this.user(request));
  }

  @Get(':examId')
  paper(@Param('examId', ParseUUIDPipe) examId: string, @Req() request: AuthenticatedRequest) {
    return this.exams.paper(examId, this.user(request));
  }

  @Delete(':examId')
  @UseGuards(PermissionsGuard)
  @Permissions('manage_exams')
  remove(@Param('examId', ParseUUIDPipe) examId: string, @Req() request: AuthenticatedRequest) {
    return this.exams.deleteExam(examId, this.user(request));
  }

  @Put(':examId/questions')
  @UseGuards(PermissionsGuard)
  @Permissions('manage_exams')
  setQuestions(@Param('examId', ParseUUIDPipe) examId: string, @Body() body: SetExamQuestionsDto, @Req() request: AuthenticatedRequest) {
    return this.exams.setQuestions(examId, body, this.user(request));
  }

  @Post(':examId/publish')
  @UseGuards(PermissionsGuard)
  @Permissions('manage_exams')
  publish(@Param('examId', ParseUUIDPipe) examId: string, @Req() request: AuthenticatedRequest) {
    return this.exams.publish(examId, this.user(request));
  }

  @Get(':examId/attempts')
  @UseGuards(PermissionsGuard)
  @Permissions('manage_exams')
  attempts(@Param('examId', ParseUUIDPipe) examId: string, @Req() request: AuthenticatedRequest) {
    return this.exams.attempts(examId, this.user(request));
  }

  @Post(':examId/attempts')
  startAttempt(@Param('examId', ParseUUIDPipe) examId: string, @Req() request: AuthenticatedRequest) {
    return this.exams.startAttempt(examId, this.user(request));
  }

  @Post(':examId/attempts/submit')
  submitAttempt(@Param('examId', ParseUUIDPipe) examId: string, @Body() body: SubmitAttemptDto, @Req() request: AuthenticatedRequest) {
    return this.exams.submitAttempt(examId, body, this.user(request));
  }
}
