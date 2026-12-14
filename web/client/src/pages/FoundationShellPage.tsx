import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

export default function FoundationShellPage({ title, route }: { title: string; route: string }) {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <CardTitle className="font-display text-xl">{title}</CardTitle>
          <Badge variant="accent">Phase 3 Foundation</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-2 text-sm text-[#A1A1B3]">
        <p>
          Studio Mastering Console foundation is active on route <code className="text-[#F4F4F6]">{route}</code>.
        </p>
        <p className="text-xs text-[#717182]">
          Full page implementations arrive in Phases 4, 5, and 6.
        </p>
      </CardContent>
    </Card>
  );
}
