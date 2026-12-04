import { plainToInstance } from 'class-transformer';
import { validateOrReject } from 'class-validator';
import { CreateUserDto } from '../modules/users/dto/create-user.dto.js';
import { UserRole } from '../modules/users/enums/user.enum.js';
import { UsersService } from '../modules/users/users.service.js';
import { AppDataSource } from './data-source.js';

async function createAdmin() {
  const dto = plainToInstance(CreateUserDto, {
    fullName: process.env.ADMIN_FULL_NAME,
    email: process.env.ADMIN_EMAIL,
    temporaryPassword: process.env.ADMIN_PASSWORD,
  });
  try {
    await validateOrReject(dto, {
      validationError: { target: false, value: false },
    });
  } catch {
    throw new Error(
      'Set ADMIN_FULL_NAME, ADMIN_EMAIL and ADMIN_PASSWORD (8–128 characters)',
    );
  }

  await AppDataSource.initialize();
  try {
    await new UsersService(AppDataSource).createAccount(
      dto,
      dto.temporaryPassword,
      UserRole.ADMIN,
    );
    console.log('Administrator account created.');
  } finally {
    await AppDataSource.destroy();
  }
}

createAdmin().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : 'Cannot create administrator',
  );
  process.exitCode = 1;
});
