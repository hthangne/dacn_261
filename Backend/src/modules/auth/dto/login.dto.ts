import { PickType } from '@nestjs/swagger';
import { IsString, Length } from 'class-validator';
import { AccountDetailsDto } from '../../users/dto/create-user.dto.js';

export class LoginDto extends PickType(AccountDetailsDto, ['email'] as const) {
  @IsString()
  @Length(1, 128)
  password: string;
}
