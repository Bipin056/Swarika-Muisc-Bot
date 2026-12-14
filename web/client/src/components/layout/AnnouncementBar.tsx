import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Sparkles, X } from 'lucide-react';

export function AnnouncementBar() {
  const [dismissed, setDismissed] = useState(false);

  return (
    <AnimatePresence initial={false}>
      {!dismissed ? (
        <motion.div
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
          className="relative z-50 overflow-hidden border-b border-[#26232F] bg-[#121117]/95"
        >
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2 text-xs sm:px-6">
            <div className="flex min-w-0 flex-1 items-center justify-center gap-2.5 text-[#A1A1B3]">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#EC4899]" aria-hidden="true" />
              <span className="truncate">
                Obsidian Mastering Stage: Live SSE Dashboard &amp; Lavalink v4 Queue Engine now online.
              </span>
              <Link
                to="/features"
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#EC4899]/40 bg-[#EC4899]/10 px-2.5 py-0.5 text-[11px] font-medium text-[#F9A8D4] transition-colors hover:bg-[#EC4899]/20"
              >
                Explore
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </Link>
            </div>
            <button
              type="button"
              onClick={() => setDismissed(true)}
              aria-label="Dismiss announcement"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#717182] transition-colors hover:bg-[#1A1720] hover:text-[#F4F4F6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B5CF6] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
