import { useState } from 'react';
import type { FormEvent } from 'react';
import { getErrorMessage } from '../../shared/application';
import type { GreetingGateway } from './greeting.shared';

export function useGreeting(gateway: GreetingGateway) {
  const [name, setName] = useState('');
  const [result, setResult] = useState('');

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      setResult(await gateway.greet(name));
    } catch (error) {
      setResult(`Error: ${getErrorMessage(error)}`);
    }
  }

  return { name, result, onNameChange: setName, onSubmit };
}
