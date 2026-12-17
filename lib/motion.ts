export const M3_EASE_EMPHASIZED: [number, number, number, number] = [0.2, 0, 0, 1];
export const M3_EASE_DECELERATE: [number, number, number, number] = [0.05, 0.7, 0.1, 1];
export const M3_EASE_ACCELERATE: [number, number, number, number] = [0.3, 0, 0.8, 0.15];

export const M3_SPRING_EXPRESSIVE = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 32,
  mass: 0.8,
};

export const M3_SPRING_SPATIAL = {
  type: 'spring' as const,
  stiffness: 340,
  damping: 28,
  mass: 0.85,
};

export const M3_TRANSITION_ENTER = {
  duration: 0.28,
  ease: M3_EASE_DECELERATE,
};

export const M3_TRANSITION_EXIT = {
  duration: 0.16,
  ease: M3_EASE_ACCELERATE,
};

