import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { AlertCircle, Inbox, Loader2, RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EASE_SMOOTH } from '@/lib/motion';

export function StatusBadge({
  status,
  label,
}: {
  status: 'operational' | 'degraded' | 'offline' | 'live' | 'idle';
  label: string;
}) {
  const variant =
    status === 'operational' || status === 'live'
      ? 'live'
      : status === 'degraded'
        ? 'warn'
        : status === 'offline'
          ? 'danger'
          : 'default';

  const reduceMotion = useReducedMotion();
  return (
    <Badge variant={variant}>
      <span className="relative inline-flex h-1.5 w-1.5 items-center justify-center" aria-hidden="true">
        {variant === 'live' && !reduceMotion ? (
          <motion.span
            className="absolute inline-flex h-full w-full rounded-full bg-[#10B981]"
            animate={{ scale: [1, 2.1, 1], opacity: [0.7, 0, 0.7] }}
            transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
          />
        ) : null}
        <span
          className={`relative h-1.5 w-1.5 rounded-full ${
            variant === 'live'
              ? 'bg-[#10B981]'
              : variant === 'warn'
                ? 'bg-[#F59E0B]'
                : variant === 'danger'
                  ? 'bg-[#EF4444]'
                  : 'bg-[#717182]'
          }`}
        />
      </span>
      <span>{label}</span>
    </Badge>
  );
}

export function StateLoading({ label = 'Loading data...' }: { label?: string }) {
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease: EASE_SMOOTH }}>
      <Card>
        <CardContent className="flex items-center justify-center gap-3 py-12 text-sm text-[#A1A1B3]">
          <Loader2 className="h-4 w-4 animate-spin text-[#8B5CF6]" aria-hidden="true" />
          <span>{label}</span>
        </CardContent>
      </Card>
    </motion.div>
  );
}

export function StateEmpty({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.24, ease: EASE_SMOOTH }}>
      <Card>
        <CardContent className="flex flex-col items-center justify-center py-12 text-center">
          <Inbox className="mb-3 h-8 w-8 text-[#717182]" aria-hidden="true" />
          <h3 className="text-base font-medium text-[#F4F4F6]">{title}</h3>
          <p className="mt-1 max-w-md text-sm text-[#A1A1B3]">{description}</p>
          {action ? <div className="mt-5">{action}</div> : null}
        </CardContent>
      </Card>
    </motion.div>
  );
}

export function StateError({
  title = 'Unable to load resource',
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease: EASE_SMOOTH }}>
      <Card className="border-[#EF4444]/40">
        <CardContent className="flex flex-col items-start justify-between gap-4 py-6 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#EF4444]" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-semibold text-[#F4F4F6]">{title}</h3>
              <p className="mt-1 text-sm text-[#A1A1B3]">{message}</p>
            </div>
          </div>
          {onRetry ? (
            <Button variant="secondary" size="sm" onClick={onRetry}>
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </Button>
          ) : null}
        </CardContent>
      </Card>
    </motion.div>
  );
}
