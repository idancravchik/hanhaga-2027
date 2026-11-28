import { Request } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';

export interface AuthenticatedRequest extends Request {
  superAdmin?: DecodedIdToken;
  requestId?: string;
}

export interface PaginationMeta {
  limit: number;
  nextCursor?: string | null;
  total?: number;
}

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  pagination?: PaginationMeta;
}

export interface ApiErrorDetail {
  field?: string;
  issue: string;
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: ApiErrorDetail[];
    requestId?: string;
  };
}
