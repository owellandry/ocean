import type { ReactNode } from 'react';

interface ResultMessageProps {
  children: ReactNode;
}

export function ResultMessage({ children }: ResultMessageProps) {
  return <p className="mt-4 min-h-[1.2rem] break-words text-cyan-200">{children}</p>;
}
