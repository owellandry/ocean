import type { ButtonHTMLAttributes } from 'react';

type ActionButtonProps = ButtonHTMLAttributes<HTMLButtonElement>;

export function ActionButton({ className = '', ...props }: ActionButtonProps) {
  return (
    <button
      {...props}
      className={`w-full rounded-lg bg-cyan-400 p-3 font-semibold text-slate-900 transition-colors hover:bg-cyan-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-200 ${className}`}
    />
  );
}
