const BARS = [
  { delay: '0ms', height: '75%' },
  { delay: '180ms', height: '100%' },
  { delay: '320ms', height: '55%' },
  { delay: '120ms', height: '90%' },
  { delay: '420ms', height: '65%' },
  { delay: '240ms', height: '85%' },
  { delay: '90ms', height: '50%' },
  { delay: '360ms', height: '95%' },
  { delay: '150ms', height: '70%' },
  { delay: '290ms', height: '80%' },
  { delay: '60ms', height: '60%' },
  { delay: '210ms', height: '88%' },
];

export function AudioEqualizer({ active = true }: { active?: boolean }) {
  return (
    <div className="flex h-8 items-end gap-1" aria-hidden="true">
      {BARS.map((bar, idx) => (
        <span
          key={idx}
          style={{
            height: bar.height,
            animationDelay: bar.delay,
            animationPlayState: active ? 'running' : 'paused',
          }}
          className="swarika-eq-bar w-1 rounded-full bg-gradient-to-t from-[#8B5CF6] to-[#EC4899]"
        />
      ))}
    </div>
  );
}
