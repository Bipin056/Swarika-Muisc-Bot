import type { Variants } from 'motion/react';

export const EASE_SMOOTH = [0.22, 1, 0.36, 1] as const;

export const pageVariants: Variants = {
  initial: { opacity: 0, y: 10 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.28, ease: EASE_SMOOTH },
  },
  exit: {
    opacity: 0,
    y: -6,
    transition: { duration: 0.18, ease: EASE_SMOOTH },
  },
};

export function staggerContainer(stagger = 0.055, delay = 0.03): Variants {
  return {
    hidden: {},
    visible: {
      transition: {
        staggerChildren: stagger,
        delayChildren: delay,
      },
    },
  };
}

export const fadeUpItem: Variants = {
  hidden: { opacity: 0, y: 12 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.38, ease: EASE_SMOOTH },
  },
};

export const tabContentVariants: Variants = {
  initial: { opacity: 0, y: 8 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.22, ease: EASE_SMOOTH },
  },
  exit: {
    opacity: 0,
    y: -6,
    transition: { duration: 0.15, ease: EASE_SMOOTH },
  },
};

export const accordionVariants: Variants = {
  initial: { height: 0, opacity: 0 },
  animate: {
    height: 'auto',
    opacity: 1,
    transition: { duration: 0.24, ease: EASE_SMOOTH },
  },
  exit: {
    height: 0,
    opacity: 0,
    transition: { duration: 0.18, ease: EASE_SMOOTH },
  },
};

export const scrollReveal = {
  initial: 'hidden' as const,
  whileInView: 'visible' as const,
  viewport: { once: true, amount: 0.12 },
};

export const pressableTap = {
  whileHover: { y: -1 },
  whileTap: { scale: 0.985 },
  transition: { duration: 0.16, ease: EASE_SMOOTH },
};
