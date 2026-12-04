import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { IsCalendarDate } from '../../../common/dto/calendar-date.js';

export class DailyLogResultDto {
  @IsBoolean()
  isCompleted: boolean;

  @IsInt()
  @Min(0)
  @Max(10)
  painLevel: number;

  @IsOptional()
  @IsBoolean()
  isCooperative?: boolean | null;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  parentNotes?: string | null;
}

export class CreateDailyLogDto extends DailyLogResultDto {
  @IsUUID()
  childId: string;

  @IsCalendarDate()
  date: string;

  @IsOptional()
  @IsUUID()
  planId?: string | null;
}
