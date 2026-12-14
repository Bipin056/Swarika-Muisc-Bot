import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown, Search } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { StateEmpty, StateError, StateLoading } from '@/components/domain/StateViews';
import { EASE_SMOOTH, accordionVariants, tabContentVariants } from '@/lib/motion';

interface CommandItem {
  name: string;
  alias?: string;
  category: string;
  usage: string;
  description: string;
  permission?: string;
  premium?: boolean;
  example?: string;
}

export default function CommandsPage() {
  const [commands, setCommands] = useState<CommandItem[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [query, setQuery] = useState('');
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadCommands = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<{
        commands?: CommandItem[];
        categories?: string[];
      }>('/api/commands');
      setCommands(Array.isArray(data.commands) ? data.commands : []);
      setCategories(Array.isArray(data.categories) ? data.categories : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load command catalog.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCommands();
  }, [loadCommands]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return commands.filter((cmd) => {
      if (selectedCategory !== 'All' && cmd.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        cmd.name.toLowerCase().includes(q) ||
        (cmd.alias || '').toLowerCase().includes(q) ||
        cmd.description.toLowerCase().includes(q) ||
        cmd.category.toLowerCase().includes(q)
      );
    });
  }, [commands, selectedCategory, query]);

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <Badge variant="accent">Command Reference</Badge>
        <h1 className="font-display text-3xl font-semibold text-[#F4F4F6] sm:text-4xl">
          Swarika Command Catalog
        </h1>
        <p className="max-w-2xl text-sm text-[#A1A1B3]">
          Live reference generated directly from Swarika&apos;s central command catalog.
        </p>
      </div>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#717182]" aria-hidden="true" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search commands, aliases, descriptions..."
            className="pl-9"
            aria-label="Search commands"
          />
        </div>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Command categories">
          {Array.from(new Set(['All', ...categories])).map((cat) => {
            const active = cat === selectedCategory;
            return (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedCategory(cat)}
                className={`relative min-h-[38px] rounded-md border px-3 text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B5CF6] ${
                  active
                    ? 'border-[#8B5CF6]/50 text-[#F4F4F6]'
                    : 'border-[#242430] bg-[#121218] text-[#A1A1B3] hover:text-[#F4F4F6]'
                }`}
              >
                {active ? (
                  <motion.span
                    layoutId="commands-category-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-md bg-[#8B5CF6]/15"
                    aria-hidden="true"
                  />
                ) : null}
                <span className="relative z-10">{cat}</span>
              </button>
            );
          })}
        </div>
      </div>

      <AnimatePresence mode="wait">
        {loading ? (
          <StateLoading key="cmd-loading" label="Loading command catalog..." />
        ) : error ? (
          <StateError key="cmd-error" title="Unable to load commands" message={error} onRetry={() => void loadCommands()} />
        ) : filtered.length === 0 ? (
          <StateEmpty
            key="cmd-empty"
            title="No matching commands"
            description="Try clearing your search query or selecting another category."
          />
        ) : (
          <motion.div
            key={`${selectedCategory}:${query}`}
            variants={tabContentVariants}
            initial="initial"
            animate="animate"
            exit="exit"
          >
            <div className="hidden rounded-lg border border-[#242430] bg-[#121218] md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Command</TableHead>
                    <TableHead>Usage</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead>Access</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((cmd) => {
                    const rowKey = `${cmd.category}:${cmd.name}`;
                    const isExpanded = expandedKey === rowKey;
                    return (
                      <Fragment key={rowKey}>
                        <TableRow
                          onClick={() => setExpandedKey(isExpanded ? null : rowKey)}
                          className="cursor-pointer transition-colors hover:bg-[#1A1720]/50"
                        >
                          <TableCell className="whitespace-nowrap">
                            <div className="flex items-center gap-2 font-mono text-sm font-semibold text-[#F4F4F6]">
                              <ChevronDown
                                className={`h-3.5 w-3.5 text-[#717182] transition-transform duration-200 ${
                                  isExpanded ? 'rotate-180 text-[#EC4899]' : ''
                                }`}
                                aria-hidden="true"
                              />
                              <span>{cmd.name}</span>
                            </div>
                            {cmd.alias && cmd.alias !== 'None' ? (
                              <div className="pl-5 font-mono text-xs text-[#717182]">alias: {cmd.alias}</div>
                            ) : null}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-[#A1A1B3]">{cmd.usage}</TableCell>
                          <TableCell className="max-w-md text-sm text-[#A1A1B3]">{cmd.description}</TableCell>
                          <TableCell className="whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <Badge variant="default">{cmd.permission || 'Everyone'}</Badge>
                              {cmd.premium ? <Badge variant="accent">Premium</Badge> : null}
                            </div>
                          </TableCell>
                        </TableRow>
                        {isExpanded ? (
                          <TableRow className="bg-[#0E0D13] hover:bg-[#0E0D13]">
                            <TableCell colSpan={4} className="p-0">
                              <motion.div
                                initial={{ opacity: 0, y: -4 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ duration: 0.18, ease: EASE_SMOOTH }}
                                className="flex flex-wrap items-center gap-4 px-6 py-3 text-xs text-[#A1A1B3]"
                              >
                                <span>
                                  Category: <strong className="text-[#F4F4F6]">{cmd.category}</strong>
                                </span>
                                {cmd.example ? (
                                  <span>
                                    Example: <code className="text-[#F9A8D4]">{cmd.example}</code>
                                  </span>
                                ) : null}
                              </motion.div>
                            </TableCell>
                          </TableRow>
                        ) : null}
                      </Fragment>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            <div className="grid gap-3 md:hidden">
              {filtered.map((cmd) => {
                const rowKey = `${cmd.category}:${cmd.name}:m`;
                const isExpanded = expandedKey === rowKey;
                return (
                  <Card key={rowKey} className="overflow-hidden">
                    <CardContent className="space-y-2 p-4">
                      <button
                        type="button"
                        onClick={() => setExpandedKey(isExpanded ? null : rowKey)}
                        className="flex w-full items-center justify-between gap-2 text-left"
                      >
                        <span className="font-mono text-sm font-semibold text-[#F4F4F6]">{cmd.name}</span>
                        <div className="flex items-center gap-2">
                          <Badge variant="default">{cmd.category}</Badge>
                          <ChevronDown
                            className={`h-4 w-4 text-[#717182] transition-transform duration-200 ${
                              isExpanded ? 'rotate-180 text-[#EC4899]' : ''
                            }`}
                            aria-hidden="true"
                          />
                        </div>
                      </button>
                      <p className="text-sm text-[#A1A1B3]">{cmd.description}</p>
                      <div className="rounded border border-[#242430] bg-[#0B0B0F] px-2.5 py-1.5 font-mono text-xs text-[#A1A1B3]">
                        {cmd.usage}
                      </div>
                      <AnimatePresence initial={false}>
                        {isExpanded ? (
                          <motion.div
                            variants={accordionVariants}
                            initial="initial"
                            animate="animate"
                            exit="exit"
                            className="overflow-hidden pt-1 text-xs text-[#A1A1B3]"
                          >
                            <div>Access: {cmd.permission || 'Everyone'}</div>
                            {cmd.example ? (
                              <div className="mt-1">
                                Example: <code className="text-[#F9A8D4]">{cmd.example}</code>
                              </div>
                            ) : null}
                          </motion.div>
                        ) : null}
                      </AnimatePresence>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
