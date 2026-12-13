import { useCallback, useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { StateEmpty, StateError, StateLoading } from '@/components/domain/StateViews';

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
          {['All', ...categories].map((cat) => {
            const active = cat === selectedCategory;
            return (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedCategory(cat)}
                className={`min-h-[38px] rounded-md border px-3 text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B5CF6] ${
                  active
                    ? 'border-[#8B5CF6]/50 bg-[#8B5CF6]/15 text-[#F4F4F6]'
                    : 'border-[#242430] bg-[#121218] text-[#A1A1B3] hover:text-[#F4F4F6]'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      {loading ? (
        <StateLoading label="Loading command catalog..." />
      ) : error ? (
        <StateError title="Unable to load commands" message={error} onRetry={() => void loadCommands()} />
      ) : filtered.length === 0 ? (
        <StateEmpty
          title="No matching commands"
          description="Try clearing your search query or selecting another category."
        />
      ) : (
        <>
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
                {filtered.map((cmd) => (
                  <TableRow key={`${cmd.category}:${cmd.name}`}>
                    <TableCell className="whitespace-nowrap">
                      <div className="font-mono text-sm font-semibold text-[#F4F4F6]">{cmd.name}</div>
                      {cmd.alias && cmd.alias !== 'None' ? (
                        <div className="font-mono text-xs text-[#717182]">alias: {cmd.alias}</div>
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
                ))}
              </TableBody>
            </Table>
          </div>

          <div className="grid gap-3 md:hidden">
            {filtered.map((cmd) => (
              <Card key={`${cmd.category}:${cmd.name}:m`}>
                <CardContent className="space-y-2 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-sm font-semibold text-[#F4F4F6]">{cmd.name}</span>
                    <Badge variant="default">{cmd.category}</Badge>
                  </div>
                  <p className="text-sm text-[#A1A1B3]">{cmd.description}</p>
                  <div className="rounded border border-[#242430] bg-[#0B0B0F] px-2.5 py-1.5 font-mono text-xs text-[#A1A1B3]">
                    {cmd.usage}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
