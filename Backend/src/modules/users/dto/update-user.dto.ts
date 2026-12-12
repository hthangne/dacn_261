import { PartialType } from '@nestjs/swagger';
import { IsIn, IsEnum } from 'class-validator';
import { AccountDetailsDto } from './create-user.dto.js';
import { UserRole, UserStatus } from '../enums/user.enum.js';

export class UpdateUserDto extends PartialType(AccountDetailsDto, {
  skipNullProperties: false,
}) {}

export class UpdateUserStatusDto {
  @IsIn([UserStatus.ACTIVE, UserStatus.LOCKED])
  status: UserStatus.ACTIVE | UserStatus.LOCKED;
}

export class UpdateUserRoleDto {
  @IsEnum(UserRole)
  role: UserRole;
}
