import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../../common/auth/access.js';
import type { AuthenticatedUser } from '../../common/auth/access.js';
import { UserRole } from '../users/enums/user.enum.js';
import { DailyLogsService } from './daily-logs.service.js';
import { CreateDailyLogDto } from './dto/create-daily-log.dto.js';
import { ListDailyLogsDto } from './dto/list-daily-logs.dto.js';
import { UpdateDailyLogDto } from './dto/update-daily-log.dto.js';

@ApiTags('Daily logs')
@ApiBearerAuth()
@Roles(UserRole.PARENT, UserRole.DOCTOR)
@Controller('daily-logs')
export class DailyLogsController {
  constructor(private readonly logs: DailyLogsService) {}

  @Roles(UserRole.PARENT)
  @Post()
  create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: CreateDailyLogDto,
  ) {
    return this.logs.create(actor, dto);
  }

  @Get()
  findAll(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() filter: ListDailyLogsDto,
  ) {
    return this.logs.findAll(actor, filter);
  }

  @Get(':id')
  findOne(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.logs.findOne(actor, id);
  }

  @Roles(UserRole.PARENT)
  @Patch(':id')
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDailyLogDto,
  ) {
    return this.logs.update(actor, id, dto);
  }
}
