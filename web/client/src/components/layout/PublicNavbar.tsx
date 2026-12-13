import { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Menu, Disc3 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';

const NAV_ITEMS = [
  { to: '/features', label: 'Features' },
  { to: '/commands', label: 'Commands' },
  { to: '/premium', label: 'Premium' },
  { to: '/docs', label: 'Docs' },
  { to: '/status', label: 'Status' },
  { to: '/support', label: 'Support' },
];

export function PublicNavbar() {
  const { loggedIn, user, isStaff, isOwner, logout } = useAuth();
  const [open, setOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 border-b border-[#242430] bg-[#0B0B0F]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <Link
          to="/"
          className="flex items-center gap-2.5 text-base font-semibold text-[#F4F4F6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B5CF6] rounded px-1"
        >
          <Disc3 className="h-5 w-5 text-[#8B5CF6]" aria-hidden="true" />
          <span className="font-display tracking-tight">Swarika</span>
        </Link>

        <nav className="hidden items-center gap-1 md:flex" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `rounded-md px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B5CF6] ${
                  isActive
                    ? 'bg-[#181820] text-[#F4F4F6]'
                    : 'text-[#A1A1B3] hover:bg-[#121218] hover:text-[#F4F4F6]'
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="hidden items-center gap-2.5 md:flex">
          <Button variant="secondary" size="sm" asChild>
            <a href="/invite" target="_blank" rel="noopener noreferrer">
              Add to Discord
            </a>
          </Button>
          {loggedIn ? (
            <>
              <Button size="sm" asChild>
                <Link to="/dashboard">Dashboard</Link>
              </Button>
              {isStaff ? (
                <Button variant="outline" size="sm" asChild>
                  <Link to="/staff">Staff</Link>
                </Button>
              ) : null}
              {isOwner ? (
                <Button variant="outline" size="sm" asChild>
                  <Link to="/owner">Owner</Link>
                </Button>
              ) : null}
              <Button variant="ghost" size="sm" onClick={() => void logout()} title={user?.username}>
                Sign out
              </Button>
            </>
          ) : (
            <Button size="sm" asChild>
              <Link to="/login">Sign in</Link>
            </Button>
          )}
        </div>

        <div className="md:hidden">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button variant="outline" size="icon" aria-label="Open navigation menu">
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
                          ? 'bg-[#181820] text-[#F4F4F6]'
                          : 'text-[#A1A1B3] hover:bg-[#181820] hover:text-[#F4F4F6]'
                      }`
                    }
                  >
                    {item.label}
                  </NavLink>
                ))}
              </div>
              <div className="my-4 h-px bg-[#242430]" />
              <div className="flex flex-col gap-2">
                <Button variant="secondary" asChild>
                  <a href="/invite" target="_blank" rel="noopener noreferrer">
                    Add to Discord
                  </a>
                </Button>
                {loggedIn ? (
                  <>
                    <Button asChild>
                      <Link to="/dashboard" onClick={() => setOpen(false)}>
                        Dashboard
                      </Link>
                    </Button>
                    {isStaff ? (
                      <Button variant="outline" asChild>
                        <Link to="/staff" onClick={() => setOpen(false)}>
                          Staff Portal
                        </Link>
                      </Button>
                    ) : null}
                    {isOwner ? (
                      <Button variant="outline" asChild>
                        <Link to="/owner" onClick={() => setOpen(false)}>
                          Owner Portal
                        </Link>
                      </Button>
                    ) : null}
                    <Button
                      variant="ghost"
                      onClick={() => {
                        setOpen(false);
                        void logout();
                      }}
                    >
                      Sign out
                    </Button>
                  </>
                ) : (
                  <Button asChild>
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
