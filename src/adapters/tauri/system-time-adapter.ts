import { invoke } from '@tauri-apps/api/core';
import type { SystemTimeGateway, SystemTimePayload } from '../../features/system-time';

export class SystemTimeAdapter implements SystemTimeGateway {
  getSystemTime(): Promise<SystemTimePayload> {
    return invoke<SystemTimePayload>('get_time');
  }
}
