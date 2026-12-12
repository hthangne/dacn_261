import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ALLOWED_ROLES, PUBLIC_ROUTE } from '../../common/auth/access.js';
import type { AuthenticatedRequest } from '../../common/auth/access.js';
import type { UserRole } from '../users/enums/user.enum.js';
import { AuthService } from './auth.service.js';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext) {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE, targets))
      return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = /^Bearer ([^\s]+)$/i.exec(
      request.headers.authorization ?? '',
    )?.[1];
    if (!token)
      throw new UnauthorizedException('A Bearer access token is required');

    request.user = await this.auth.authenticate(token);
    const roles = this.reflector.getAllAndOverride<UserRole[]>(
      ALLOWED_ROLES,
      targets,
    );
    if (roles && !roles.includes(request.user.role)) {
      throw new ForbiddenException('Your role cannot perform this action');
    }
    return true;
  }
}
