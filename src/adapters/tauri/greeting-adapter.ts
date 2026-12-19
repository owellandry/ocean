import { invoke } from '@tauri-apps/api/core';
import type { GreetingGateway } from '../../features/greeting';

export class GreetingAdapter implements GreetingGateway {
  greet(name: string): Promise<string> {
    return invoke<string>('greet', { name });
  }
}
