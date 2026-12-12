import { QueryFailedError } from 'typeorm';

export function isPostgresError(error: unknown, code: string): boolean {
  return error instanceof QueryFailedError && error.driverError?.code === code;
}
