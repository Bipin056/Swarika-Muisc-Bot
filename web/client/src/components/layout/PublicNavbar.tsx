import { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { motion } from 'motion/react';
import { Disc3, Menu } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';

const NAV_ITEMS = [
  { to: '/features', label: 'Features' },
  { to: '/commands', label: 'Commands' },
  { to: '/docs', label: 'Docs' },
  { to: '/status', label: 'Status' },
  { to: '/team', label: 'Team' },
];

export function PublicNavbar() {
  const { loggedIn, user, isStaff, isOwner, logout } = useAuth();
  const [open, setOpen] = useState(false);

  return (
    <header className="sticky top-3 z-40 mx-auto w-full max-w-6xl px-3 sm:px-6">
      <div className="flex h-14 items-center justify-between gap-3 rounded-full border border-[#26232F] bg-[#121117]/90 px-4 shadow-lg backdrop-blur-md transition-colors duration-300">
        <Link
          to="/"
          className="group flex shrink-0 items-center gap-2.5 rounded-full px-1 py-1 text-base font-semibold text-[#F4F4F6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B5CF6]"
        >
          <motion.span
            whileHover={{ rotate: 90 }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#EC4899]/40 bg-[#1A1720]"
          >
            <Disc3 className="h-4 w-4 text-[#EC4899]" aria-hidden="true" />
          </motion.span>
          <span className="font-display tracking-tight">
            Swarika<span className="text-[#EC4899]">.</span>
          </span>
        </Link>

        <nav className="hidden items-center gap-0.5 md:flex" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `relative rounded-full px-3 py-1.5 text-sm font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B5CF6] ${
                  isActive
                    ? 'text-[#F4F4F6]'
                    : 'text-[#A1A1B3] hover:text-[#F4F4F6]'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  {isActive ? (
                    <motion.span
                      layoutId="public-nav-active-pill"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-full border border-[#26232F] bg-[#1A1720]"
                      aria-hidden="true"
                    />
                  ) : null}
                  <span className="relative z-10">{item.label}</span>
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="hidden shrink-0 items-center gap-2 md:flex">
          <Button
            size="sm"
            variant="outline"
            className="rounded-full border-[#EC4899]/45 bg-[#EC4899]/12 text-[#F9A8D4] hover:bg-[#EC4899]/22 hover:text-white"
            asChild
          >
            <a href="/invite" target="_blank" rel="noopener noreferrer">
              Add to Discord
            </a>
          </Button>
          {loggedIn ? (
            <>
              <Button size="sm" className="rounded-full" asChild>
                <Link to="/dashboard">Dashboard</Link>
              </Button>
              {isStaff ? (
                <Button variant="outline" size="sm" className="rounded-full" asChild>
                  <Link to="/staff">Staff</Link>
                </Button>
              ) : null}
              {isOwner ? (
                <Button variant="outline" size="sm" className="rounded-full" asChild>
                  <Link to="/owner">Owner</Link>
                </Button>
              ) : null}
              <Button variant="ghost" size="sm" className="rounded-full" onClick={() => void logout()} title={user?.username}>
                Sign out
              </Button>
            </>
          ) : (
            <Button size="sm" variant="secondary" className="rounded-full" asChild>
              <Link to="/login">Login</Link>
            </Button>
          )}
        </div>

        <div className="flex items-center gap-2 md:hidden">
          {!loggedIn ? (
            <Button size="sm" variant="secondary" className="rounded-full" asChild>
              <Link to="/login">Login</Link>
            </Button>
          ) : (
            <Button size="sm" className="rounded-full" asChild>
              <Link to="/dashboard">Dashboard</Link>
            </Button>
          )}
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button variant="outline" size="icon" className="rounded-full" aria-label="Open navigation menu">
                <Menu className="h-5 w-5" />
              </Button>
            </SheetTrigger>
            <SheetContent aria-label="Mobile navigation">
              <div className="mt-4 flex flex-col gap-1">
                {NAV_ITEMS.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setOpen(false)}
                    className={({ isActive }) =>
                      `flex min-h-[44px] items-center rounded-md px-3 text-sm font-medium ${
                        isActive
                          ? 'bg-[#1A1720] text-[#F4F4F6]'
                          : 'text-[#A1A1B3] hover:bg-[#1A1720] hover:text-[#F4F4F6]'
                      }`
                    }
                  >
                    {item.label}
                  </NavLink>
                ))}
              </div>
              <div className="my-4 h-px bg-[#26232F]" />
              <div className="flex flex-col gap-2">
                <Button className="rounded-full bg-[#EC4899] hover:bg-[#DB2777]" asChild>
                  <a href="/invite" target="_blank" rel="noopener noreferrer">
                    Add to Discord
                  </a>
                </Button>
                {loggedIn ? (
                  <>
                    <Button variant="secondary" className="rounded-full" asChild>
                      <Link to="/dashboard" onClick={() => setOpen(false)}>
                        Customer Dashboard
                      </Link>
                    </Button>
                    {isStaff ? (
                      <Button variant="outline" className="rounded-full" asChild>
                        <Link to="/staff" onClick={() => setOpen(false)}>
                          Staff Portal
                        </Link>
                      </Button>
                    ) : null}
                    {isOwner ? (
                      <Button variant="outline" className="rounded-full" asChild>
                        <Link to="/owner" onClick={() => setOpen(false)}>
                          Owner Operations
                        </Link>
                      </Button>
                    ) : null}
                    <Button
                      variant="ghost"
                      className="rounded-full"
                      onClick={() => {
                        setOpen(false);
                        void logout();
                      }}
                    >
                      Sign out
                    </Button>
                  </>
                ) : (
                  <Button variant="secondary" className="rounded-full" asChild>
                    <Link to="/login" onClick={() => setOpen(false)}>
                      Sign in with Discord
                    </Link>
                  </Button>
                )}
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}
