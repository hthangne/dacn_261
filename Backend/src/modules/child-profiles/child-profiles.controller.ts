import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../../common/auth/access.js';
import type { AuthenticatedUser } from '../../common/auth/access.js';
import { UserRole } from '../users/enums/user.enum.js';
import { ChildProfilesService } from './child-profiles.service.js';
import { CreateChildProfileDto } from './dto/create-child-profile.dto.js';
import {
  AssignDoctorDto,
  UpdateChildProfileDto,
} from './dto/update-child-profile.dto.js';

@ApiTags('Child profiles')
@ApiBearerAuth()
@Roles(UserRole.PARENT, UserRole.DOCTOR)
@Controller('child-profiles')
export class ChildProfilesController {
  constructor(private readonly childProfiles: ChildProfilesService) {}

  @Roles(UserRole.PARENT)
  @Post()
  create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: CreateChildProfileDto,
  ) {
    return this.childProfiles.create(actor, dto);
  }

  @Get()
  findAll(@CurrentUser() actor: AuthenticatedUser) {
    return this.childProfiles.findAll(actor);
  }

  @Get(':id')
  findOne(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.childProfiles.findOne(actor, id);
  }

  @Patch(':id')
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateChildProfileDto,
  ) {
    return this.childProfiles.update(actor, id, dto);
  }

  @Roles(UserRole.ADMIN)
  @Patch(':id/assignment')
  assignDoctor(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignDoctorDto,
  ) {
    return this.childProfiles.assignDoctor(id, dto.doctorId);
  }
}
