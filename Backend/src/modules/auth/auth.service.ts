import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isUUID } from 'class-validator';
import { jwtVerify, SignJWT } from 'jose';
import type { AuthenticatedUser } from '../../common/auth/access.js';
import { verifyPassword } from '../../common/auth/password.js';
import { UserRole, UserStatus } from '../users/enums/user.enum.js';
import { publicUser, UsersService } from '../users/users.service.js';
import type { ChangePasswordDto } from './dto/change-password.dto.js';
import type { LoginDto } from './dto/login.dto.js';
import type { RegisterDto } from './dto/register.dto.js';

const issuer = 'dacn261';
const audience = 'dacn261-api';
const algorithm = 'HS256';
const tokenLifetime = 3600;

@Injectable()
export class AuthService {
  private readonly secret: Uint8Array;

  constructor(
    config: ConfigService,
    private readonly users: UsersService,
  ) {
    const secret = config.get<string>('JWT_SECRET') ?? '';
    this.secret = new TextEncoder().encode(secret.trim());
    if (this.secret.length < 32) {
      throw new Error('JWT_SECRET must contain at least 32 bytes');
    }
  }

  register(dto: RegisterDto) {
    return this.users.createAccount(dto, dto.password, UserRole.PARENT);
  }

  async login(dto: LoginDto) {
    const user = await this.users.findForLogin(dto.email);
    const valid = await verifyPassword(dto.password, user?.passwordHash);
    if (!valid || !user || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException(
        'Invalid credentials or inactive account',
      );
    }

    const accessToken = await new SignJWT({
      userId: user.userId,
      role: user.role,
      authVersion: user.authVersion,
    })
      .setProtectedHeader({ alg: algorithm, typ: 'JWT' })
      .setSubject(user.userId)
      .setIssuer(issuer)
      .setAudience(audience)
      .setIssuedAt()
      .setExpirationTime(`${tokenLifetime}s`)
      .sign(this.secret);

    return {
      accessToken,
      tokenType: 'Bearer',
      expiresIn: tokenLifetime,
      user: publicUser(user),
    };
  }

  async authenticate(token: string): Promise<AuthenticatedUser> {
    const payload = await this.verifyToken(token);
    if (
      typeof payload.sub !== 'string' ||
      !isUUID(payload.sub) ||
      payload.userId !== payload.sub
    ) {
      throw new UnauthorizedException('Invalid access token');
    }
    const user = await this.users.findById(payload.sub);
    if (
      !user ||
      user.status !== UserStatus.ACTIVE ||
      payload.role !== user.role ||
      payload.authVersion !== user.authVersion
    ) {
      throw new UnauthorizedException('Access token is no longer valid');
    }
    return { userId: user.userId, role: user.role };
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    if (dto.currentPassword === dto.newPassword) {
      throw new BadRequestException(
        'New password must differ from the current password',
      );
    }
    const user = await this.users.findWithPassword(userId);
    if (
      !user ||
      !(await verifyPassword(dto.currentPassword, user.passwordHash))
    ) {
      throw new UnauthorizedException('Current password is incorrect');
    }
    const changed = await this.users.updatePassword(
      userId,
      user.authVersion,
      dto.newPassword,
    );
    if (!changed)
      throw new UnauthorizedException('Account credentials have changed');
  }

  private async verifyToken(token: string) {
    try {
      const result = await jwtVerify(token, this.secret, {
        algorithms: [algorithm],
        issuer,
        audience,
        requiredClaims: ['sub', 'iat', 'exp'],
      });
      return result.payload;
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }
  }
}
