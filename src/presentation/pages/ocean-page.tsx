import {
  GreetingVisual,
  useGreeting,
  type GreetingGateway,
} from '../../features/greeting';
import {
  SystemTimeVisual,
  useSystemTime,
  type SystemTimeGateway,
} from '../../features/system-time';

interface OceanPageProps {
  greetingGateway: GreetingGateway;
  systemTimeGateway: SystemTimeGateway;
}

export function OceanPage({ greetingGateway, systemTimeGateway }: OceanPageProps) {
  const greeting = useGreeting(greetingGateway);
  const systemTime = useSystemTime(systemTimeGateway);

  return (
    <div className="flex min-h-screen flex-col items-center bg-gradient-to-br from-slate-900 to-blue-900 p-6 font-sans text-slate-50 sm:p-8">
      <header className="mb-8 text-center">
        <h1 className="mb-2 bg-gradient-to-r from-cyan-400 to-indigo-400 bg-clip-text text-5xl font-bold text-transparent">
          Ocean
        </h1>
        <p className="text-lg text-slate-400">
          Construido con <strong>Rust</strong> + <strong>Tauri</strong> + <strong>React</strong>
        </p>
      </header>

      <main className="flex w-full max-w-[800px] flex-wrap justify-center gap-8">
        <GreetingVisual {...greeting} />
        <SystemTimeVisual {...systemTime} />
      </main>
    </div>
  );
}
