import { useState } from 'react';
import { motion } from 'motion/react';
import { ExternalLink, AlertTriangle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';

export interface TeamMemberRecord {
  id?: string | null;
  discordId?: string | null;
  needsConfig?: boolean;
  name?: string;
  displayName?: string;
  username?: string;
  avatar?: string | null;
  avatarUrl?: string | null;
  role?: string;
  category?: 'founder' | 'engineering' | 'operations' | string;
  description?: string;
  discordUrl?: string | null;
  githubUrl?: string | null;
}

const EASE = [0.16, 1, 0.3, 1] as const;

export function TeamMemberCard({
  member,
  featured = false,
  index = 0,
}: {
  member: TeamMemberRecord;
  featured?: boolean;
  index?: number;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  const displayName = member.displayName || member.name || member.username || 'Team Member';
  const username = member.username && member.username !== displayName ? `@${member.username}` : null;
  const avatarSrc = !imgFailed ? member.avatarUrl || member.avatar || null : null;
  const initials = displayName
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'SW';

  const categoryLabel =
    member.category === 'founder'
      ? 'Founder & Core'
      : member.category === 'engineering'
        ? 'Engineering'
        : 'Staff Operations';

  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.38, delay: index * 0.06, ease: EASE }}
      whileHover={{ y: -3 }}
      className="h-full"
    >
      <Card
        className={`group relative h-full overflow-hidden transition-colors duration-200 ${
          featured
            ? 'border-[#EC4899]/40 bg-[#121117] hover:border-[#EC4899]/75'
            : 'border-[#26232F] bg-[#121117] hover:border-[#8B5CF6]/55'
        }`}
      >
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-[#EC4899]/8 via-[#8B5CF6]/5 to-transparent"
          aria-hidden="true"
        />
        <CardContent className="relative flex h-full flex-col justify-between gap-5 p-6">
          <div className="flex flex-col items-center text-center sm:flex-row sm:items-start sm:text-left gap-4">
            {/* Circular Avatar (84px–96px) with Rose/Violet Gradient Ring */}
            <div className="relative shrink-0 rounded-full bg-gradient-to-tr from-[#EC4899] to-[#8B5CF6] p-[2px]">
              <div className="h-20 w-20 sm:h-24 sm:w-24 overflow-hidden rounded-full bg-[#1A1720]">
                {avatarSrc ? (
                  <img
                    src={avatarSrc}
                    alt={`${displayName} Discord avatar`}
                    loading="lazy"
                    decoding="async"
                    onError={() => setImgFailed(true)}
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center font-display text-xl font-semibold text-[#F4F4F6]">
                    {initials}
                  </div>
                )}
              </div>
            </div>

            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                <Badge variant={featured ? 'accent' : 'default'} className="text-[11px]">
                  {categoryLabel}
                </Badge>
                {member.needsConfig ? (
                  <Badge variant="warn" className="text-[10px]">
                    <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                    Needs Discord ID
                  </Badge>
                ) : null}
              </div>

              <h3 className="truncate font-display text-lg font-semibold text-[#F4F4F6]" title={displayName}>
                {displayName}
              </h3>

              {username ? (
                <p className="truncate font-mono text-xs text-[#A1A1B3]">{username}</p>
              ) : null}

              {member.role ? (
                <p className="text-xs font-medium text-[#F9A8D4]">{member.role}</p>
              ) : null}
            </div>
          </div>

          {member.description ? (
            <p className="text-sm leading-relaxed text-[#A1A1B3]">{member.description}</p>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#26232F] pt-3.5 text-xs">
            <span className="truncate font-mono text-[11px] text-[#717182]">
              {member.discordId ? `ID: ${member.discordId}` : 'Discord ID unconfigured'}
            </span>
            <div className="flex items-center gap-3">
              {member.discordUrl ? (
                <a
                  href={member.discordUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-[#A1A1B3] transition-colors hover:text-[#F4F4F6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B5CF6] rounded px-1"
                >
                  Discord
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              ) : null}
              {member.githubUrl ? (
                <a
                  href={member.githubUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-[#A1A1B3] transition-colors hover:text-[#F4F4F6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B5CF6] rounded px-1"
                >
                  GitHub
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              ) : null}
            </div>
          </div>
        </CardContent>
      </Card>
    </motion.div>
  );
}
