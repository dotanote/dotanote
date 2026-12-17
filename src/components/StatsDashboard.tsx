import { ChevronRight, Info } from 'lucide-react';
import { TranscriptionResult } from '../services/transcription';
import { useHints } from '../lib/hints';

interface StatsDashboardProps {
  setIsOpen: (open: boolean) => void;
  history: TranscriptionResult[];
}

export function StatsDashboard({ setIsOpen, history }: StatsDashboardProps) {
  const showHints = useHints();
  const totalWords = history.reduce((acc, item) => {
    return acc + item.text.split(/\s+/).filter((w) => w.length > 0).length;
  }, 0);

  const magicFormatsApplied = history.filter((item) => item.enhancedText).length;

  // Time saved compares typing at 40 words per minute with speaking at 150.
  const writingTime = totalWords / 40;
  const speakingTime = totalWords / 150;
  const timeSavedMinutes = Math.max(0, Math.round(writingTime - speakingTime));

  const formatTime = (minutes: number) => {
    if (minutes === 0) return '0m';
    if (minutes < 60) return `${minutes}m`;
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return `${h}h ${m}m`;
  };

  const formatNumber = (num: number) => {
    if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
    return num.toString();
  };
  return (
    <div className="w-80 bg-[#151619]/80 backdrop-blur-3xl border-l border-white/5 px-6 pb-6 safe-pt safe-pb h-full flex flex-col relative overflow-y-auto z-40 no-scrollbar">
      <button
        onClick={() => setIsOpen(false)}
        className="absolute left-0 top-1/2 -translate-y-1/2 -translate-x-1/2 p-1 bg-[#151619] border border-white/5 rounded-full text-white/50 hover:text-white"
      >
        <ChevronRight size={16} />
      </button>

      <h2 className="text-white font-bold mb-8">Dashboard</h2>

      <div className="space-y-6 px-2">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <span className="text-white/50 text-sm">Total words</span>
            {showHints && (
              <div className="relative group flex items-center">
                <Info
                  size={14}
                  className="text-white/30 hover:text-white/70 cursor-help transition-colors"
                />
                <div className="absolute top-full mt-2 -left-2 w-48 p-2 bg-[#1a1a1a] border border-white/10 rounded shadow-xl opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all z-50 pointer-events-none">
                  <p className="text-xs text-white/70 leading-relaxed">
                    Total number of words transcribed across all your notes.
                  </p>
                </div>
              </div>
            )}
          </div>
          <span className="text-white font-mono font-medium text-lg">
            {formatNumber(totalWords)}
          </span>
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <span className="text-white/50 text-sm">Magic Formats</span>
            {showHints && (
              <div className="relative group flex items-center">
                <Info
                  size={14}
                  className="text-white/30 hover:text-white/70 cursor-help transition-colors"
                />
                <div className="absolute top-full mt-2 -left-2 w-48 p-2 bg-[#1a1a1a] border border-white/10 rounded shadow-xl opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all z-50 pointer-events-none">
                  <p className="text-xs text-white/70 leading-relaxed">
                    Number of times you’ve used AI to enhance and format your notes.
                  </p>
                </div>
              </div>
            )}
          </div>
          <span className="text-white font-mono font-medium text-lg">{magicFormatsApplied}</span>
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <span className="text-white/50 text-sm">Time saved</span>
            {showHints && (
              <div className="relative group flex items-center">
                <Info
                  size={14}
                  className="text-white/30 hover:text-white/70 cursor-help transition-colors"
                />
                <div className="absolute top-full mt-2 -left-2 w-64 p-3 bg-[#1a1a1a] border border-white/10 rounded-lg shadow-xl opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all z-50 pointer-events-none">
                  <p className="text-xs text-white/70 leading-relaxed">
                    <strong className="text-white">How is this calculated?</strong>
                    <br />
                    Mathematically, the average person writes at 40 words per minute, but speaks at
                    150 words per minute. This metric shows the exact time you’ve saved by dictating
                    instead of typing.
                  </p>
                </div>
              </div>
            )}
          </div>
          <span className="text-white font-mono font-medium text-lg text-green-400">
            {formatTime(timeSavedMinutes)}
          </span>
        </div>
      </div>
    </div>
  );
}
