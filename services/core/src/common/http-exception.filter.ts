import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { ZodError } from 'zod';
import { AppError } from './errors.js';

interface ErrorBody {
  error: { code: string; message: string; details?: unknown };
}

/** Every failure leaves the API in one shape: { error: { code, message, details? } }. */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('HttpException');

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse();
    const req = host.switchToHttp().getRequest();
    let status = 500;
    let body: ErrorBody = { error: { code: 'INTERNAL', message: 'Something went wrong on our side. Please try again.' } };

    if (exception instanceof AppError) {
      status = exception.status;
      body = { error: { code: exception.code, message: exception.message, details: exception.details } };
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
