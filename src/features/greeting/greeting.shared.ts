import type { FormEvent } from 'react';

export interface GreetingGateway {
  greet(name: string): Promise<string>;
}

export interface GreetingViewModel {
  name: string;
  result: string;
  onNameChange(name: string): void;
  onSubmit(event: FormEvent<HTMLFormElement>): void;
}
