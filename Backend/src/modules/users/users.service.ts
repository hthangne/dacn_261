import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { isPostgresError } from '../../common/database-errors.js';
import { hashPassword } from '../../common/auth/password.js';
import { ChildProfile } from '../child-profiles/entities/child-profile.entity.js';
import type { AccountDetailsDto } from './dto/create-user.dto.js';
import type { UpdateUserDto } from './dto/update-user.dto.js';
import { Doctor } from './entities/doctor.entity.js';
import { Parent } from './entities/parent.entity.js';
import { User } from './entities/user.entity.js';
import { UserRole, UserStatus } from './enums/user.enum.js';

export function publicUser(user: User) {
  const { userId, fullName, email, phone, role, status, createdAt, updatedAt } =
    user;
  return { userId, fullName, email, phone, role, status, createdAt, updatedAt };
}

@Injectable()
export class UsersService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async createAccount(
    details: AccountDetailsDto,
    password: string,
    role: UserRole,
  ) {
    const email = details.email.trim().toLowerCase();
    const passwordHash = await hashPassword(password);

    try {
      return await this.dataSource.transaction(async (manager) => {
        await this.assertAvailableEmail(manager, email);
        const repository = manager.getRepository(User);
        const user = await repository.save(
          repository.create({
            email,
            fullName: details.fullName.trim(),
            phone: details.phone ?? null,
            passwordHash,
            role,
          }),
        );
        await this.ensureRoleProfile(manager, user.userId, role);
        return publicUser(user);
      });
    } catch (error) {
      if (isPostgresError(error, '23505')) {
        throw new ConflictException('Email already in use');
      }
      throw error;
    }
  }

  async findForLogin(email: string): Promise<User | undefined> {
    const users = await this.dataSource
      .getRepository(User)
      .createQueryBuilder('account')
      .addSelect('account.passwordHash')
      .where('LOWER(account.email) = :email', { email })
      .take(2)
      .getMany();
    return users.length === 1 ? users[0] : undefined;
  }

  findById(userId: string): Promise<User | null> {
    return this.dataSource.getRepository(User).findOneBy({ userId });
  }

  findWithPassword(userId: string): Promise<User | null> {
    return this.dataSource
      .getRepository(User)
      .createQueryBuilder('account')
      .addSelect('account.passwordHash')
      .where('account.userId = :userId AND account.status = :status', {
        userId,
        status: UserStatus.ACTIVE,
      })
      .getOne();
  }

  async updatePassword(userId: string, authVersion: number, password: string) {
    const passwordHash = await hashPassword(password);
    const result = await this.dataSource
      .getRepository(User)
      .update(
        { userId, authVersion, status: UserStatus.ACTIVE },
        { passwordHash, authVersion: authVersion + 1 },
      );
    return result.affected === 1;
  }

  async findAll() {
    const users = await this.dataSource.getRepository(User).find({
      order: { createdAt: 'DESC', userId: 'ASC' },
    });
    return users.map(publicUser);
  }

  async findOne(userId: string) {
    const user = await this.findById(userId);
    if (!user) throw new NotFoundException('User not found');
    return publicUser(user);
  }

  async update(userId: string, dto: UpdateUserDto) {
    if (Object.values(dto).every((value) => value === undefined)) {
      throw new BadRequestException('Provide at least one field to update');
    }
    try {
      return await this.dataSource.transaction(async (manager) => {
        const repository = manager.getRepository(User);
        const user = await this.findLockedUser(manager, userId);
        if (dto.email && dto.email !== user.email) {
          await this.assertAvailableEmail(manager, dto.email, userId);
        }
        repository.merge(user, dto);
        return publicUser(await repository.save(user));
      });
    } catch (error) {
      if (isPostgresError(error, '23505')) {
        throw new ConflictException('Email already in use');
      }
      throw error;
    }
  }

  updateStatus(
    actorId: string,
    userId: string,
    status: UserStatus.ACTIVE | UserStatus.LOCKED,
  ) {
    return this.changeAccountAccess(actorId, userId, async (manager, user) => {
      if (user.status === status) return false;
      if (status === UserStatus.LOCKED)
        await this.assertOtherActiveAdmin(manager, user);
      user.status = status;
      return true;
    });
  }

  updateRole(actorId: string, userId: string, role: UserRole) {
    return this.changeAccountAccess(actorId, userId, async (manager, user) => {
      if (user.role === role) return false;
      if (userId === actorId) {
        throw new ForbiddenException('You cannot change your own role');
      }
      await this.assertOtherActiveAdmin(manager, user);
      await this.ensureRoleProfile(manager, userId, role);
      if (user.role === UserRole.DOCTOR) {
        await manager
          .getRepository(ChildProfile)
          .update({ doctorId: userId }, { doctorId: null });
      }
      user.role = role;
      return true;
    });
  }

  private async changeAccountAccess(
    actorId: string,
    userId: string,
    change: (manager: EntityManager, user: User) => Promise<boolean>,
  ) {
    return this.dataSource.transaction(async (manager) => {
      // Serialize admin access changes so concurrent requests cannot remove the last active admin.
      await manager.query(
        "SELECT pg_advisory_xact_lock(hashtext('dacn261:manage-user-access'))",
      );
      const actor = await this.findLockedUser(manager, actorId);
      if (actor.role !== UserRole.ADMIN || actor.status !== UserStatus.ACTIVE) {
        throw new ForbiddenException('An active administrator is required');
      }
      const user =
        userId === actorId ? actor : await this.findLockedUser(manager, userId);
      if (await change(manager, user)) {
        user.authVersion += 1;
        await manager.getRepository(User).save(user);
      }
      return publicUser(user);
    });
  }

  private async assertOtherActiveAdmin(manager: EntityManager, user: User) {
    if (user.role !== UserRole.ADMIN || user.status !== UserStatus.ACTIVE)
      return;
    const activeAdmins = await manager.getRepository(User).countBy({
      role: UserRole.ADMIN,
      status: UserStatus.ACTIVE,
    });
    if (activeAdmins <= 1)
      throw new ConflictException(
        'The last active administrator must remain active',
      );
  }

  private async assertAvailableEmail(
    manager: EntityManager,
    email: string,
    userId?: string,
  ) {
    const matchingAccounts = manager
      .getRepository(User)
      .createQueryBuilder('account')
      .where('LOWER(account.email) = :email', { email });
    if (userId)
      matchingAccounts.andWhere('account.userId <> :userId', { userId });
    if (await matchingAccounts.getExists())
      throw new ConflictException('Email already in use');
  }

  private async findLockedUser(
    manager: EntityManager,
    userId: string,
  ): Promise<User> {
    const user = await manager.getRepository(User).findOne({
      where: { userId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  private async ensureRoleProfile(
    manager: EntityManager,
    userId: string,
    role: UserRole,
  ) {
    if (role === UserRole.PARENT) {
      await manager
        .getRepository(Parent)
        .createQueryBuilder()
        .insert()
        .values({ userId })
        .orIgnore()
        .execute();
    }
    if (role === UserRole.DOCTOR) {
      await manager
        .getRepository(Doctor)
        .createQueryBuilder()
        .insert()
        .values({ userId })
        .orIgnore()
        .execute();
    }
  }
}
