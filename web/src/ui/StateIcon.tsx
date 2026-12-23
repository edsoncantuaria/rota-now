/*
 * An icon that stands for a state (open/closed, on/off) and morphs when the state changes.
 * Everything else in the app is a plain lucide-react icon.
 */
import type { IconNode } from 'lucide';
import { MorphIcon } from 'morphicons/react';

export function StateIcon({
  icon,
  size = 16,
  className = '',
}: {
  icon: IconNode;
  size?: number;
  className?: string;
}) {
  return (
    <MorphIcon
      icon={icon}
      size={size}
      reducedMotion="user"
      spring="snappy"
      className={`lucide shrink-0 ${className}`}
    />
  );
}
