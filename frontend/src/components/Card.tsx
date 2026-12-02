import { ReactNode } from 'react';

export default function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-wood-200 bg-cream-50 shadow-[0_12px_35px_rgba(75,42,31,0.08)] ${className}`}>{children}</div>;
}
