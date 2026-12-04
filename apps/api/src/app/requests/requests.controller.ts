import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { CreateRequestDto } from './dto/request.dto';
import { RequestsService } from './requests.service';

@Controller('requests')
export class RequestsController {
  constructor(private readonly requests: RequestsService) {}

  /** Public endpoint: a school submits a request to get a site. */
  @HttpCode(201)
  @Post()
  create(@Body() dto: CreateRequestDto) {
    return this.requests.create(dto);
  }
}
