import { invoke } from '@tauri-apps/api/core';
import type { OceanGateway } from '../../application/ports/ocean-gateway';
import type { SystemTime } from '../../domain/models/system-time';

export class TauriOceanGateway implements OceanGateway {
  greet(name: string): Promise<string> {
    return invoke<string>('greet', { name });
  }

  getSystemTime(): Promise<SystemTime> {
    return invoke<SystemTime>('get_time');
  }
}
