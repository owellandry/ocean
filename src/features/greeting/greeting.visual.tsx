import { ActionButton, FeatureCard, ResultMessage } from '../../shared/ui';
import type { GreetingViewModel } from './greeting.shared';

export function GreetingVisual({
  name,
  result,
  onNameChange,
  onSubmit,
}: GreetingViewModel) {
  return (
    <FeatureCard title="Saludo desde Rust">
      <form onSubmit={onSubmit} className="flex flex-col">
        <label htmlFor="name" className="mb-2 text-sm text-slate-300">
          Tu nombre:
        </label>
        <input
          id="name"
          type="text"
          placeholder="Escribe tu nombre"
          value={name}
          onChange={(event) => onNameChange(event.target.value)}
          className="mb-4 w-full rounded-lg bg-black/30 p-3 text-slate-50 placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
        />
        <ActionButton type="submit">Saludar</ActionButton>
      </form>
      <ResultMessage>{result}</ResultMessage>
    </FeatureCard>
  );
}
