import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { ZodError } from 'zod';
import { AppError } from './errors.js';

interface ErrorBody {
  error: { code: string; message: string; details?: unknown };
}

/**
 * HTTP: every failure leaves the API in one shape: { error: { code, message, details? } }.
 * Socket.IO handlers receive a structured `exception` event instead.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('HttpException');

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') {
      // Never leak internals over the socket; clients get a code they can act on.
      const client = host.switchToWs().getClient<{ emit: (event: string, payload: unknown) => void }>();
      const payload = exception instanceof AppError ? { status: 'error', code: exception.code, message: exception.message } : { status: 'error', message: 'Something went wrong on our side. Please try again.' };
      client.emit('exception', payload);
      if (!(exception instanceof AppError)) {
        const err = exception as Error;
        this.logger.error(`ws handler → ${err?.message}`, err?.stack);
      }
      return;
    }
    const res = host.switchToHttp().getResponse();
    const req = host.switchToHttp().getRequest();
    let status = 500;
    let body: ErrorBody = { error: { code: 'INTERNAL', message: 'Something went wrong on our side. Please try again.' } };

    if (exception instanceof AppError) {
      status = exception.status;
      body = { error: { code: exception.code, message: exception.message, details: exception.details } };
      for (const [key, value] of Object.entries(exception.headers ?? {})) res.setHeader(key, value);
    } else if (exception instanceof ZodError) {
      status = 400;
      body = { error: { code: 'VALIDATION', message: exception.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') } };
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const r = exception.getResponse();
      const message = typeof r === 'string' ? r : ((r as { message?: string | string[] }).message ?? exception.message);
      body = { error: { code: typeof r === 'object' && r && 'code' in r ? String((r as { code: string }).code) : HttpStatus[status], message: Array.isArray(message) ? message.join('; ') : message } };
    } else {
      const err = exception as Error;
      this.logger.error(`${req?.method} ${req?.url} → ${err?.message}`, err?.stack);
    }
    res.status(status).json({ ...body, status });
  }
}
