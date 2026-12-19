import type { OceanGateway } from '../ports/ocean-gateway';

export async function getSystemTime(gateway: OceanGateway): Promise<string> {
  const { message, timestamp } = await gateway.getSystemTime();
  return `${message}: ${new Date(timestamp * 1000).toLocaleString()}`;
}
