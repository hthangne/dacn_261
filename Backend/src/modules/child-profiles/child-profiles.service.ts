import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { AuthenticatedUser } from '../../common/auth/access.js';
import { todayInVietnam } from '../../common/dto/calendar-date.js';
import { Doctor } from '../users/entities/doctor.entity.js';
import { User } from '../users/entities/user.entity.js';
import { UserRole, UserStatus } from '../users/enums/user.enum.js';
import type { CreateChildProfileDto } from './dto/create-child-profile.dto.js';
import type { UpdateChildProfileDto } from './dto/update-child-profile.dto.js';
import { ChildProfile } from './entities/child-profile.entity.js';

export function childAccess(actor: AuthenticatedUser) {
  if (actor.role === UserRole.PARENT) return { parentId: actor.userId };
  if (actor.role === UserRole.DOCTOR) return { doctorId: actor.userId };
  throw new ForbiddenException(
    'Only parents and assigned doctors can access child records',
  );
}

function withAge(profile: ChildProfile) {
  const today = todayInVietnam();
  const yearDifference =
    Number(today.slice(0, 4)) - Number(profile.dob.slice(0, 4));
  const age = yearDifference - Number(today.slice(5) < profile.dob.slice(5));
  return { ...profile, age };
}

function assertValidProfile(dto: Partial<CreateChildProfileDto>) {
  if (dto.dob && dto.dob > todayInVietnam()) {
    throw new BadRequestException('Date of birth cannot be in the future');
  }
  if ((dto.height ?? 1) <= 0 || (dto.weight ?? 1) <= 0) {
    throw new BadRequestException(
      'Height and weight must be greater than zero',
    );
  }
}

@Injectable()
export class ChildProfilesService {
  constructor(
    @InjectRepository(ChildProfile)
    private readonly profiles: Repository<ChildProfile>,
  ) {}

  async create(actor: AuthenticatedUser, dto: CreateChildProfileDto) {
    assertValidProfile(dto);
    const profile = this.profiles.create({
      ...dto,
      parentId: actor.userId,
      doctorId: null,
      height: dto.height ?? null,
      weight: dto.weight ?? null,
      familyMedicalHistory: dto.familyMedicalHistory ?? null,
    });
    return withAge(await this.profiles.save(profile));
  }

  async findAll(actor: AuthenticatedUser) {
    const profiles = await this.profiles.find({
      where: childAccess(actor),
      order: { createdAt: 'DESC', childId: 'ASC' },
    });
    return profiles.map(withAge);
  }

  async findOne(actor: AuthenticatedUser, childId: string) {
    const profile = await this.profiles.findOneBy({
      childId,
      ...childAccess(actor),
    });
    if (!profile) throw new NotFoundException('Child profile not found');
    return withAge(profile);
  }

  async update(
    actor: AuthenticatedUser,
    childId: string,
    dto: UpdateChildProfileDto,
  ) {
    return this.profiles.manager.transaction(async (manager) => {
      const repository = manager.getRepository(ChildProfile);
      const profile = await repository.findOne({
        where: { childId, ...childAccess(actor) },
        lock: { mode: 'pessimistic_write' },
      });
      if (!profile) throw new NotFoundException('Child profile not found');
      if (dto.severityLevel !== undefined && actor.role !== UserRole.DOCTOR) {
        throw new ForbiddenException(
          'Only the assigned doctor can set the severity level',
        );
      }
      if (Object.values(dto).every((value) => value === undefined)) {
        throw new BadRequestException('Provide at least one field to update');
      }
      assertValidProfile(dto);
      repository.merge(profile, dto);
      return withAge(await repository.save(profile));
    });
  }

  async assignDoctor(childId: string, doctorId: string | null) {
    return this.profiles.manager.transaction(async (manager) => {
      if (doctorId) {
        const account = await manager.getRepository(User).findOne({
          where: {
            userId: doctorId,
            role: UserRole.DOCTOR,
            status: UserStatus.ACTIVE,
          },
          lock: { mode: 'pessimistic_write' },
        });
        if (
          !account ||
          !(await manager.getRepository(Doctor).existsBy({ userId: doctorId }))
        ) {
          throw new BadRequestException(
            'doctorId must identify an active doctor',
          );
        }
      }

      const result = await manager
        .getRepository(ChildProfile)
        .update({ childId }, { doctorId });
      if (result.affected !== 1)
        throw new NotFoundException('Child profile not found');
      return { childId, doctorId };
    });
  }
}
