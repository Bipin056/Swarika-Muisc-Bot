import React from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { PublicNavbar } from '@/components/layout/PublicNavbar';
import { Footer } from '@/components/layout/Footer';
import { tabContentVariants } from '@/lib/motion';

export interface ShellNavItem {
  id: string;
  label: string;
}

export function DashboardShell({
  title,
  subtitle,
  navItems,
  activeId,
  onSelect,
  children,
}: {
  title: string;
  subtitle?: string;
  navItems: ShellNavItem[];
  activeId: string;
  onSelect: (id: string) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-[#0B0B0F] text-[#F4F4F6]">
      <PublicNavbar />
      <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6 lg:flex-row lg:px-8">
        <aside className="w-full shrink-0 lg:w-60" aria-label={`${title} sections`}>
          <div className="rounded-lg border border-[#242430] bg-[#121218] p-3">
            <div className="border-b border-[#242430] px-2 pb-3 mb-2">
              <h1 className="font-display text-sm font-semibold text-[#F4F4F6]">{title}</h1>
              {subtitle ? <p className="mt-0.5 text-xs text-[#717182]">{subtitle}</p> : null}
            </div>
            <div className="flex gap-1 overflow-x-auto lg:flex-col">
              {navItems.map((item) => {
                const active = item.id === activeId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelect(item.id)}
                    className={`relative min-h-[44px] sm:min-h-[38px] shrink-0 rounded-md px-3 text-left text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B5CF6] cursor-pointer active:scale-[0.99] ${
                      active
                        ? 'text-[#F4F4F6]'
                        : 'text-[#A1A1B3] hover:bg-[#181820]/60 hover:text-[#F4F4F6]'
                    }`}
                  >
                    {active ? (
                      <motion.span
                        layoutId={`portal-sidebar-active-${title}`}
                        transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                        className="absolute inset-0 rounded-md border border-[#242430] bg-[#181820]"
                        aria-hidden="true"
                      />
                    ) : null}
                    <span className="relative z-10">{item.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="mt-3 border-t border-[#242430] pt-3 px-2 text-xs text-[#717182]">
              <Link to="/" className="hover:text-[#F4F4F6] transition-colors">Back to Public Site</Link>
            </div>
          </div>
        </aside>
        <main className="min-w-0 flex-1">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={activeId}
              variants={tabContentVariants}
              initial="initial"
              animate="animate"
              exit="exit"
            >
              {children}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
      <Footer />
    </div>
  );
}
