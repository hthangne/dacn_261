import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  MaxLength,
} from 'class-validator';
import { IsCalendarDate } from '../../../common/dto/calendar-date.js';
import { Gender } from '../enums/child.enum.js';

export class CreateChildProfileDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 100)
  fullName: string;

  @IsCalendarDate()
  dob: string;

  @IsEnum(Gender)
  gender: Gender;

  @IsOptional()
  @IsNumber()
  height?: number | null;

  @IsOptional()
  @IsNumber()
  weight?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  familyMedicalHistory?: string | null;
}
