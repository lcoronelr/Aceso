/**
 * Standard API error envelope. See docs/api.md.
 * Never expose stack traces or raw exception messages through this shape.
 */
export interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
    requestId: string;
  };
}
