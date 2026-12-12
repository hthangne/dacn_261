import { IsString, Length } from 'class-validator';
import { AccountDetailsDto } from '../../users/dto/create-user.dto.js';

export class RegisterDto extends AccountDetailsDto {
  @IsString()
  @Length(8, 128)
  password: string;
}
