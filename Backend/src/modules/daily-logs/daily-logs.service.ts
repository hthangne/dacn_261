import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Between,
  IsNull,
  LessThanOrEqual,
  MoreThanOrEqual,
  Not,
  Repository,
} from 'typeorm';
import type { AuthenticatedUser } from '../../common/auth/access.js';
import { isPostgresError } from '../../common/database-errors.js';
import { todayInVietnam } from '../../common/dto/calendar-date.js';
import { childAccess } from '../child-profiles/child-profiles.service.js';
import { ChildProfile } from '../child-profiles/entities/child-profile.entity.js';
import { TreatmentPlan } from '../treatment-plans/entities/treatment-plan.entity.js';
import { PlanStatus } from '../treatment-plans/enums/plan.enum.js';
import type { CreateDailyLogDto } from './dto/create-daily-log.dto.js';
import type { ListDailyLogsDto } from './dto/list-daily-logs.dto.js';
import type { UpdateDailyLogDto } from './dto/update-daily-log.dto.js';
import { DailyLog } from './entities/daily-log.entity.js';

@Injectable()
export class DailyLogsService {
  constructor(
    @InjectRepository(DailyLog) private readonly logs: Repository<DailyLog>,
  ) {}

  async create(actor: AuthenticatedUser, dto: CreateDailyLogDto) {
    if (dto.date > todayInVietnam()) {
      throw new BadRequestException('Log date cannot be in the future');
    }

    try {
      return await this.logs.manager.transaction(async (manager) => {
        const child = await manager.getRepository(ChildProfile).findOneBy({
          childId: dto.childId,
          parentId: actor.userId,
        });
        if (!child) throw new NotFoundException('Child profile not found');

        if (dto.planId) {
          const plan = {
            planId: dto.planId,
            childId: dto.childId,
            status: Not(PlanStatus.CANCELLED),
          };
          const activeOnDate = await manager
            .getRepository(TreatmentPlan)
            .exists({
              where: [
                {
                  ...plan,
                  startDate: LessThanOrEqual(dto.date),
                  endDate: MoreThanOrEqual(dto.date),
                },
                {
                  ...plan,
                  startDate: LessThanOrEqual(dto.date),
                  endDate: IsNull(),
                },
              ],
            });
          if (!activeOnDate) {
            throw new BadRequestException(
              'planId must belong to the child and cover the log date',
            );
          }
        }

        const repository = manager.getRepository(DailyLog);
        return repository.save(
          repository.create({
            ...dto,
            parentId: child.parentId,
            planId: dto.planId ?? null,
            isCooperative: dto.isCooperative ?? null,
            parentNotes: dto.parentNotes ?? null,
          }),
        );
      });
    } catch (error) {
      if (isPostgresError(error, '23505')) {
        throw new ConflictException(
          'A daily log already exists for this child and date',
        );
      }
      if (isPostgresError(error, '23503')) {
        throw new ConflictException(
          'The child profile or treatment plan changed',
        );
      }
      throw error;
    }
  }

  async findAll(actor: AuthenticatedUser, filter: ListDailyLogsDto) {
    const { childId, from, to } = filter;
    if (from && to && from > to) {
      throw new BadRequestException('from must be on or before to');
    }
    const access = childAccess(actor);
    if (
      childId &&
      !(await this.logs.manager
        .getRepository(ChildProfile)
        .existsBy({ childId, ...access }))
    ) {
      throw new NotFoundException('Child profile not found');
    }
    const date =
      from && to
        ? Between(from, to)
        : from
          ? MoreThanOrEqual(from)
          : to
            ? LessThanOrEqual(to)
            : undefined;
    return this.logs.find({
      where: {
        child: access,
        ...(childId ? { childId } : {}),
        ...(date ? { date } : {}),
      },
      order: { date: 'DESC', createdAt: 'DESC', logId: 'ASC' },
    });
  }

  async findOne(actor: AuthenticatedUser, logId: string) {
    const log = await this.logs.findOneBy({ logId, child: childAccess(actor) });
    if (!log) throw new NotFoundException('Daily log not found');
    return log;
  }

  async update(
    actor: AuthenticatedUser,
    logId: string,
    dto: UpdateDailyLogDto,
  ) {
    if (Object.values(dto).every((value) => value === undefined)) {
      throw new BadRequestException('Provide at least one field to update');
    }
    return this.logs.manager.transaction(async (manager) => {
      const repository = manager.getRepository(DailyLog);
      const log = await repository.findOne({
        where: { logId, parentId: actor.userId },
        lock: { mode: 'pessimistic_write' },
      });
      if (
        !log ||
        !(await manager.getRepository(ChildProfile).existsBy({
          childId: log.childId,
          parentId: actor.userId,
        }))
      ) {
        throw new NotFoundException('Daily log not found');
      }
      if (log.date !== todayInVietnam()) {
        throw new ConflictException('Only today’s daily logs can be updated');
      }
      return repository.save(repository.merge(log, dto));
    });
  }
}
