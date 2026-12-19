import type { ReactNode } from 'react';

interface FeatureCardProps {
  title: string;
  children: ReactNode;
}

export function FeatureCard({ title, children }: FeatureCardProps) {
  return (
    <section className="w-full max-w-[300px] rounded-2xl border border-white/10 bg-white/5 p-6 shadow-[0_8px_32px_rgba(0,0,0,0.3)] backdrop-blur-md">
      <h2 className="mb-4 text-xl font-semibold text-cyan-400">{title}</h2>
      {children}
    </section>
  );
}
