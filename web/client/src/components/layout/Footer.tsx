import { Link } from 'react-router-dom';
import { Disc3 } from 'lucide-react';

export function Footer() {
  return (
    <footer className="border-t border-[#26232F] bg-[#09080C] text-sm text-[#A1A1B3]">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-4 lg:px-8">
        <div className="space-y-3 md:col-span-2">
          <div className="flex items-center gap-2 font-display text-base font-semibold text-[#F4F4F6]">
            <Disc3 className="h-4 w-4 text-[#EC4899]" aria-hidden="true" />
            <span>Swarika Audio Platform</span>
          </div>
          <p className="max-w-sm text-xs leading-relaxed text-[#717182]">
            Obsidian Mastering Stage — precision Discord music streaming engineered with Lavalink v4,
            Components V2 queue controls, and live SSE server management.
          </p>
        </div>

        <div className="space-y-2.5 text-xs">
          <div className="font-semibold uppercase tracking-wider text-[#F4F4F6]">Product</div>
          <nav className="flex flex-col gap-2" aria-label="Product footer links">
            <Link to="/features" className="hover:text-[#F4F4F6]">Features</Link>
            <Link to="/commands" className="hover:text-[#F4F4F6]">Commands</Link>
            <Link to="/docs" className="hover:text-[#F4F4F6]">Documentation</Link>
          </nav>
        </div>

        <div className="space-y-2.5 text-xs">
          <div className="font-semibold uppercase tracking-wider text-[#F4F4F6]">Platform</div>
          <nav className="flex flex-col gap-2" aria-label="Platform footer links">
            <Link to="/status" className="hover:text-[#F4F4F6]">System Status</Link>
            <Link to="/team" className="hover:text-[#F4F4F6]">Team</Link>
            <Link to="/support" className="hover:text-[#F4F4F6]">Support</Link>
            <Link to="/privacy" className="hover:text-[#F4F4F6]">Privacy</Link>
            <Link to="/terms" className="hover:text-[#F4F4F6]">Terms</Link>
          </nav>
        </div>
      </div>
    </footer>
  );
}
