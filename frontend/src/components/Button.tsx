import { ButtonHTMLAttributes } from 'react';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
}

export default function Button({ variant = 'primary', size = 'md', isLoading = false, children, disabled, className = '', ...props }: ButtonProps) {
  const variants = {
    primary: 'bg-wine-600 text-cream-50 hover:bg-wine-700',
    secondary: 'border border-wood-300 text-wine-900 hover:bg-cream-100',
    ghost: 'text-wine-700 hover:bg-cream-100'
  };
  const sizes = { sm: 'px-3 py-2 text-sm', md: 'px-4 py-2.5 text-sm', lg: 'px-6 py-3.5 text-base' };
  return <button disabled={disabled || isLoading} className={`inline-flex items-center justify-center rounded-lg font-semibold transition duration-300 disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${sizes[size]} ${className}`} {...props}>{isLoading ? 'Working...' : children}</button>;
}
