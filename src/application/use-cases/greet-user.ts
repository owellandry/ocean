import type { OceanGateway } from '../ports/ocean-gateway';

export function greetUser(gateway: OceanGateway, name: string): Promise<string> {
  return gateway.greet(name);
}
