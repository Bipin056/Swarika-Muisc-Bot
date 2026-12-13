import { Link } from 'react-router-dom';

export function Footer() {
  return (
    <footer className="border-t border-[#242430] bg-[#0B0B0F] text-sm text-[#A1A1B3]">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-10 sm:px-6 md:flex-row md:items-center md:justify-between lg:px-8">
        <div>
          <p className="font-display text-sm font-semibold text-[#F4F4F6]">Swarika Audio Platform</p>
          <p className="mt-1 text-xs text-[#717182]">
            Lavalink v4 &amp; Discord v14 music engineering.
          </p>
        </div>
        <nav className="flex flex-wrap items-center gap-5 text-xs" aria-label="Footer navigation">
          <Link to="/docs" className="hover:text-[#F4F4F6]">Documentation</Link>
          <Link to="/status" className="hover:text-[#F4F4F6]">Status</Link>
          <Link to="/support" className="hover:text-[#F4F4F6]">Support</Link>
          <Link to="/privacy" className="hover:text-[#F4F4F6]">Privacy</Link>
          <Link to="/terms" className="hover:text-[#F4F4F6]">Terms</Link>
        </nav>
      </div>
    </footer>
  );
}
