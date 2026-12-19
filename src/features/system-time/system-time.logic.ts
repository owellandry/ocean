import { useState } from 'react';
import { getErrorMessage } from '../../shared/application';
import type { SystemTimeGateway } from './system-time.shared';

export function useSystemTime(gateway: SystemTimeGateway) {
  const [result, setResult] = useState('');

  async function onRequest() {
    try {
      const { message, timestamp } = await gateway.getSystemTime();
      setResult(`${message}: ${new Date(timestamp * 1000).toLocaleString()}`);
    } catch (error) {
      setResult(`Error: ${getErrorMessage(error)}`);
    }
  }

  return { result, onRequest };
}
