import { invoke } from '@tauri-apps/api/core';

export function App() {
  const [name, setName] = React.useState('');
  const [greetResult, setGreetResult] = React.useState('');
  const [timeResult, setTimeResult] = React.useState('');

  const handleGreet = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const message = await invoke<string>('greet', { name });
      setGreetResult(message);
    } catch (error) {
      setGreetResult('Error: ' + (error as Error).message);
    }
  };

  const handleTime = async () => {
    try {
      const payload = await invoke<{ message: string; timestamp: number }>('get_time');
      const date = new Date(payload.timestamp * 1000);
      setTimeResult(`${payload.message}: ${date.toLocaleString()}`);
    } catch (error) {
      setTimeResult('Error: ' + (error as Error).message);
    }
  };

  return (
    <div className="app">
      <header>
        <h1>Ocean</h1>
        <p>Construido con <strong>Rust</strong> + <strong>Tauri</strong> + <strong>React</strong></p>
      </header>

      <main>
        <section className="card">
          <h2>Saludo desde Rust</h2>
          <form onSubmit={handleGreet}>
            <label htmlFor="name">Tu nombre:</label>
            <input
              id="name"
              type="text"
              placeholder="Escribe tu nombre"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <button type="submit">Saludar</button>
          </form>
          <p className="result">{greetResult}</p>
        </section>

        <section className="card">
          <h2>Hora del sistema</h2>
          <button onClick={handleTime}>Obtener hora</button>
          <p className="result">{timeResult}</p>
        </section>
      </main>
    </div>
  );
}

import React from 'react';

export default App;
