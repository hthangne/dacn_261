import { applyDecorators } from '@nestjs/common';
import { IsDateString, Matches } from 'class-validator';

const vietnamDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function todayInVietnam(): string {
  return vietnamDateFormatter.format(new Date());
}

export function IsCalendarDate() {
  return applyDecorators(
    Matches(/^(?!0000)\d{4}-\d{2}-\d{2}$/, {
      message: '$property must use YYYY-MM-DD',
    }),
    IsDateString({ strict: true }),
  );
}
