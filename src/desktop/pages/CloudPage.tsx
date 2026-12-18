import { Dispatch, SetStateAction } from 'react';

import { AIProvidersSettings, MagicFormatsSettings } from '../../components/Settings';
import { AIConfig, MagicFormat } from '../../types';
import { PageTitle } from '../ui';

interface CloudPageProps {
  aiConfig: AIConfig;
  setAiConfig: Dispatch<SetStateAction<AIConfig>>;
  magicFormats: MagicFormat[];
  setMagicFormats: Dispatch<SetStateAction<MagicFormat[]>>;
}

/**
 * The cloud settings of the web app, unchanged. They are drawn for a dark
 * page, so they sit on a dark panel in both appearances of the window.
 */
export function CloudPage({ aiConfig, setAiConfig, magicFormats, setMagicFormats }: CloudPageProps) {
  return (
    <div className="space-y-5">
      <PageTitle>Cloud &amp; Magic Format</PageTitle>
      <p className="text-xs text-muted">
        Experimental. Keys stay on this Mac and are only used for these features. Dictation itself
        never leaves your Mac.
      </p>

      <div className="space-y-10 rounded-xl bg-[#0a0a0a] p-6 text-white">
        <section className="space-y-4">
          <h2 className="text-base font-semibold">AI providers</h2>
          <AIProvidersSettings config={aiConfig} setConfig={setAiConfig} />
        </section>
        <section className="space-y-4">
          <h2 className="text-base font-semibold">Magic Format</h2>
          <MagicFormatsSettings formats={magicFormats} setFormats={setMagicFormats} />
        </section>
      </div>
    </div>
  );
}
