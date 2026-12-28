import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { ConfigService } from '../config/env.js';
import { verifyJwt } from './jwt.js';
import { AuthUser, IS_PUBLIC, ROLES_KEY, Role } from './auth.decorators.js';

export interface RequestWithUser extends Request {
  user?: AuthUser;
}

const extractToken = (req: Request): string | null => {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice(7).trim();
  return null;
};

/** Global guard: every route requires a valid access token unless marked @Public. */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly config: ConfigService,
  ) {}

  canActivate(ctx: ExecutionContext): boolean {
    // Only HTTP routes: Socket.IO gateways authenticate in their own handshake hook.
    if (ctx.getType() !== 'http') return true;
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]) ?? false;
    if (isPublic) return true;
    const req = ctx.switchToHttp().getRequest<RequestWithUser>();
    const token = extractToken(req);
    if (!token) throw new UnauthorizedException('Sign in to continue.');
    const claims = verifyJwt(token, this.config.get('JWT_SECRET'));
    if (!claims || claims.typ !== 'access') throw new UnauthorizedException('Your session has expired. Sign in again.');
    req.user = { userId: claims.sub, role: claims.role as Role, deviceId: claims.device_id };
    return true;
  }
}

/** Global guard: enforces @Roles on top of authentication. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    if (ctx.getType() !== 'http') return true;
    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (!roles || roles.length === 0) return true;
    const req = ctx.switchToHttp().getRequest<RequestWithUser>();
    if (!req.user) throw new UnauthorizedException('Sign in to continue.');
    if (!roles.includes(req.user.role)) throw new ForbiddenException('You are not allowed to do that.');
    return true;
  }
}
