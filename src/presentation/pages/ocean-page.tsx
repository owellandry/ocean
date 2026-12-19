import type { OceanGateway } from '../../application/ports/ocean-gateway';
import { useOcean } from '../hooks/use-ocean';

interface OceanPageProps {
  gateway: OceanGateway;
}

export function OceanPage({ gateway }: OceanPageProps) {
  const {
    name,
    setName,
    greetResult,
    timeResult,
    handleGreet,
    handleGetTime,
  } = useOcean(gateway);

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
        <section className="w-full max-w-[300px] rounded-2xl border border-white/10 bg-white/5 p-6 shadow-[0_8px_32px_rgba(0,0,0,0.3)] backdrop-blur-md">
          <h2 className="mb-4 text-xl font-semibold text-cyan-400">Saludo desde Rust</h2>
          <form onSubmit={handleGreet} className="flex flex-col">
            <label htmlFor="name" className="mb-2 text-sm text-slate-300">
              Tu nombre:
            </label>
            <input
              id="name"
              type="text"
              placeholder="Escribe tu nombre"
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="mb-4 w-full rounded-lg bg-black/30 p-3 text-slate-50 placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
            />
            <button
              type="submit"
              className="w-full rounded-lg bg-cyan-400 p-3 font-semibold text-slate-900 transition-colors hover:bg-cyan-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-200"
            >
              Saludar
            </button>
          </form>
          <p className="mt-4 min-h-[1.2rem] break-words text-cyan-200">{greetResult}</p>
        </section>

        <section className="w-full max-w-[300px] rounded-2xl border border-white/10 bg-white/5 p-6 shadow-[0_8px_32px_rgba(0,0,0,0.3)] backdrop-blur-md">
          <h2 className="mb-4 text-xl font-semibold text-cyan-400">Hora del sistema</h2>
          <button
            onClick={handleGetTime}
            className="w-full rounded-lg bg-cyan-400 p-3 font-semibold text-slate-900 transition-colors hover:bg-cyan-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-200"
          >
            Obtener hora
          </button>
          <p className="mt-4 min-h-[1.2rem] break-words text-cyan-200">{timeResult}</p>
        </section>
      </main>
    </div>
  );
}
