import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Observable, tap } from 'rxjs';
import { MetricsService } from './metrics.service';

@Injectable()
export class HttpMetricsInterceptor implements NestInterceptor {
  constructor(private readonly metrics: MetricsService) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = ctx.switchToHttp().getRequest<Request>();
    const end = this.metrics.httpRequests.startTimer();
    const route = (req.route as { path?: string } | undefined)?.path ?? req.path;
    const done = () =>
      end({
        method: req.method,
        route,
        status: String(ctx.switchToHttp().getResponse<Response>().statusCode),
      });
    return next.handle().pipe(tap({ next: done, error: done }));
  }
}
