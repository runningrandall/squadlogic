export interface RateLimiterPort {
  enforce(key: string, limit: number, windowSeconds: number): Promise<void>;
}
