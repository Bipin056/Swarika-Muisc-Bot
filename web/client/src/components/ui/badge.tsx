import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium transition-colors',
  {
    variants: {
      variant: {
        default: 'border-[#242430] bg-[#181820] text-[#A1A1B3]',
        accent: 'border-[#8B5CF6]/40 bg-[#8B5CF6]/15 text-[#C4B5FD]',
        live: 'border-[#10B981]/40 bg-[#10B981]/15 text-[#6EE7B7]',
        warn: 'border-[#F59E0B]/40 bg-[#F59E0B]/15 text-[#FCD34D]',
        danger: 'border-[#EF4444]/40 bg-[#EF4444]/15 text-[#FCA5A5]',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
