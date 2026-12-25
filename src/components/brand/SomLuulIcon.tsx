import React from 'react';

export interface SomLuulIconProps {
  size?: number | string;
  className?: string;
  variant?: 'gradient' | 'solid' | 'white' | 'dark' | 'monochrome';
  showGlow?: boolean;
}

export const SomLuulIcon: React.FC<SomLuulIconProps> = ({
  size = 40,
  className = '',
  variant = 'gradient',
  showGlow = true,
}) => {
  const dimension = typeof size === 'number' ? `${size}px` : size;
  const colorFilter =
    variant === 'white'
      ? 'brightness-0 invert'
      : variant === 'dark' || variant === 'monochrome'
        ? 'grayscale brightness-0'
        : '';

  return (
    <img
      src="/somluul_logo.png?v=official-1"
      alt="SomLuul"
      role="img"
      width={typeof size === 'number' ? size : undefined}
      height={typeof size === 'number' ? size : undefined}
      style={{ width: dimension, height: dimension }}
      className={`shrink-0 object-contain transition-all duration-300 ${showGlow ? 'drop-shadow-[0_0_10px_rgba(14,165,233,0.24)]' : ''} ${colorFilter} ${className}`}
    />
  );
};
