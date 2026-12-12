import { IsOptional, IsUUID } from 'class-validator';
import { IsCalendarDate } from '../../../common/dto/calendar-date.js';

export class ListDailyLogsDto {
  @IsOptional()
  @IsUUID()
  childId?: string;

  @IsOptional()
  @IsCalendarDate()
  from?: string;

  @IsOptional()
  @IsCalendarDate()
  to?: string;
}
