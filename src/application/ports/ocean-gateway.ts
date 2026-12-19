import type { SystemTime } from '../../domain/models/system-time';

export interface OceanGateway {
  greet(name: string): Promise<string>;
  getSystemTime(): Promise<SystemTime>;
}
