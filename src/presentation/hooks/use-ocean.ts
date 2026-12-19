import { useState } from 'react';
import type { FormEvent } from 'react';
import { getSystemTime } from '../../application/use-cases/get-system-time';
import { greetUser } from '../../application/use-cases/greet-user';
import type { OceanGateway } from '../../application/ports/ocean-gateway';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function useOcean(gateway: OceanGateway) {
  const [name, setName] = useState('');
  const [greetResult, setGreetResult] = useState('');
  const [timeResult, setTimeResult] = useState('');

  async function handleGreet(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      setGreetResult(await greetUser(gateway, name));
    } catch (error) {
      setGreetResult(`Error: ${errorMessage(error)}`);
    }
  }

  async function handleGetTime() {
    try {
      setTimeResult(await getSystemTime(gateway));
    } catch (error) {
      setTimeResult(`Error: ${errorMessage(error)}`);
    }
  }

  return {
    name,
    setName,
    greetResult,
    timeResult,
    handleGreet,
    handleGetTime,
  };
}
