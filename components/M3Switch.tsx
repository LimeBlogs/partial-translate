import { motion } from 'motion/react';
import { M3_SPRING_EXPRESSIVE } from '../lib/motion';

interface M3SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel?: string;
}

export function M3Switch({ checked, onChange, ariaLabel }: M3SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      className="m3-switch"
      data-checked={checked}
      onClick={() => onChange(!checked)}
    >
      <motion.span
        className="m3-switch-thumb"
        animate={{
          x: checked ? 18 : 2,
          width: checked ? 24 : 16,
          height: checked ? 24 : 16,
        }}
        transition={M3_SPRING_EXPRESSIVE}
      >
        {checked && (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
            <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />
          </svg>
        )}
      </motion.span>
    </button>
  );
}

