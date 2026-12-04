import { PartialType } from '@nestjs/swagger';
import { DailyLogResultDto } from './create-daily-log.dto.js';

export class UpdateDailyLogDto extends PartialType(DailyLogResultDto, {
  skipNullProperties: false,
}) {}
