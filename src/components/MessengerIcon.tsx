import React from 'react';

interface MessengerIconProps {
  size?: number;
  className?: string;
}

export const MessengerIcon: React.FC<MessengerIconProps> = ({ size = 20, className = '' }) => (
  <img
    src="/messenger-gradient.png"
    alt=""
    aria-hidden="true"
    width={size}
    height={size}
    className={`shrink-0 rounded-[3px] object-contain ${className}`}
  />
);
