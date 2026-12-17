import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

import { ModelSelector } from '../components/ModelSelector';
import { DesktopModelCatalog } from '../types';

const V3_ID = 'parakeet-tdt-0.6b-v3-int8';
const ULTRA_ID = 'parakeet-ultra-int8';
const NEMOTRON_ID = 'nemotron-3.5-streaming-560ms-int8';

const CATALOG: DesktopModelCatalog = {
  defaultModelId: V3_ID,
  activeModelId: V3_ID,
  activeModelName: 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8',
  models: [
    {
      modelId: V3_ID,
      displayName: 'NVIDIA Parakeet TDT 0.6B v3 (int8)',
      kind: 'offline',
      status: 'ready',
      sizeBytes: 670478772,
      license: {
        id: 'CC-BY-4.0',
        name: 'Creative Commons Attribution 4.0 International',
        url: 'https://creativecommons.org/licenses/by/4.0/',
        attribution: 'NVIDIA Parakeet TDT 0.6B v3 (nvidia/parakeet-tdt-0.6b-v3)',
      },
    },
    {
      modelId: ULTRA_ID,
      displayName: 'Moondream Parakeet Ultra (int8)',
      kind: 'offline',
      status: 'installed',
      sizeBytes: 670576838,
      license: {
        id: 'CC-BY-4.0',
        name: 'Creative Commons Attribution 4.0 International',
        url: 'https://creativecommons.org/licenses/by/4.0/',
        attribution: 'Moondream Parakeet Ultra attribution',
      },
    },
    {
      modelId: NEMOTRON_ID,
      displayName: 'NVIDIA Nemotron 3.5 ASR Streaming 0.6B (int8)',
      kind: 'streaming',
      status: 'not-installed',
      sizeBytes: 682215356,
      license: {
        id: 'OpenMDW-1.1',
        name: 'Open Model, Data, and Software License 1.1',
        url: 'https://openmdw.ai/license/1-1/',
        attribution:
          'NVIDIA Nemotron 3.5 ASR Streaming 0.6B (nvidia/nemotron-3.5-asr-streaming-0.6b)',
      },
    },
  ],
};

interface BridgeStubs {
  selectModel: ReturnType<typeof vi.fn>;
  getModelCatalog: ReturnType<typeof vi.fn>;
}

function installBridge(overrides: Partial<BridgeStubs> = {}): BridgeStubs {
  const stubs: BridgeStubs = {
    selectModel: vi.fn().mockResolvedValue(CATALOG),
    getModelCatalog: vi.fn().mockResolvedValue(CATALOG),
    ...overrides,
  };

  (window as unknown as { dotanoteDesktop?: unknown }).dotanoteDesktop = {
    isDesktop: true,
    getModelCatalog: stubs.getModelCatalog,
    selectModel: stubs.selectModel,
  };

  return stubs;
}

beforeEach(() => {
  delete (window as unknown as { dotanoteDesktop?: unknown }).dotanoteDesktop;
});

describe('model selector', () => {
  it('lists the three models of the catalog with their status', async () => {
    installBridge();
    render(<ModelSelector />);

    expect(await screen.findByText('NVIDIA Parakeet TDT 0.6B v3 (int8)')).toBeInTheDocument();
    expect(screen.getByText('Moondream Parakeet Ultra (int8)')).toBeInTheDocument();
    expect(screen.getByText('NVIDIA Nemotron 3.5 ASR Streaming 0.6B (int8)')).toBeInTheDocument();

    expect(screen.getByText('Model ready')).toBeInTheDocument();
    expect(screen.getByText('Installed')).toBeInTheDocument();
    expect(screen.getByText('Model not installed')).toBeInTheDocument();
  });

  it('shows a model that is installed but not active as installed', async () => {
    installBridge();
    render(<ModelSelector />);

    expect(await screen.findByText('Installed')).toBeInTheDocument();
  });

  it('shows the size of every model on disk', async () => {
    installBridge();
    render(<ModelSelector />);

    expect(await screen.findByText('639 MiB')).toBeInTheDocument();
    expect(screen.getByText('640 MiB')).toBeInTheDocument();
    expect(screen.getByText('651 MiB')).toBeInTheDocument();
  });

  it('credits every model and links to its license', async () => {
    installBridge();
    render(<ModelSelector />);

    expect(
      await screen.findByText('NVIDIA Parakeet TDT 0.6B v3 (nvidia/parakeet-tdt-0.6b-v3)')
    ).toBeInTheDocument();
    expect(screen.getByText('Moondream Parakeet Ultra attribution')).toBeInTheDocument();
    expect(
      screen.getByText(
        'NVIDIA Nemotron 3.5 ASR Streaming 0.6B (nvidia/nemotron-3.5-asr-streaming-0.6b)'
      )
    ).toBeInTheDocument();

    const ccLinks = screen.getAllByRole('link', { name: 'CC-BY-4.0' });
    expect(ccLinks).toHaveLength(2);
    for (const link of ccLinks) {
      expect(link).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/4.0/');
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('title', 'Creative Commons Attribution 4.0 International');
    }
    expect(screen.getByRole('link', { name: 'OpenMDW-1.1' })).toHaveAttribute(
      'href',
      'https://openmdw.ai/license/1-1/'
    );
  });

  it('shows a model without license data without a credit line', async () => {
    installBridge({
      getModelCatalog: vi.fn().mockResolvedValue({
        ...CATALOG,
        models: CATALOG.models.map(({ license: _license, ...entry }) => entry),
      }),
    });
    render(<ModelSelector />);

    expect(await screen.findByText('Moondream Parakeet Ultra (int8)')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('marks the model that is active', async () => {
    installBridge();
    render(<ModelSelector />);

    expect(await screen.findByText('Active')).toBeInTheDocument();
  });

  it('disables the streaming model and says why without plan IDs', async () => {
    installBridge();
    render(<ModelSelector />);

    expect(await screen.findByText('Live dictation is coming soon')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Nemotron 3.5 ASR Streaming/ })).toBeDisabled();
  });

  it('switches to the model the user chose', async () => {
    const { selectModel } = installBridge();
    render(<ModelSelector />);

    fireEvent.click(await screen.findByRole('button', { name: /Moondream Parakeet Ultra/ }));

    await waitFor(() => expect(selectModel).toHaveBeenCalledWith(ULTRA_ID));
  });

  it('disables the selector while the user can record', async () => {
    installBridge();
    render(<ModelSelector disabled />);

    expect(await screen.findByRole('button', { name: /Moondream Parakeet Ultra/ })).toBeDisabled();
  });

  it('disables the selector while a switch is running', async () => {
    let finishSwitch: (() => void) | undefined;
    installBridge({
      selectModel: vi.fn(
        () =>
          new Promise<DesktopModelCatalog>((resolve) => {
            finishSwitch = () => resolve(CATALOG);
          })
      ),
    });
    render(<ModelSelector />);

    const button = await screen.findByRole('button', { name: /Moondream Parakeet Ultra/ });
    fireEvent.click(button);

    await waitFor(() => expect(button).toBeDisabled());

    finishSwitch?.();
    await waitFor(() => expect(button).not.toBeDisabled());
  });

  it('shows the error of a rejected switch', async () => {
    installBridge({
      selectModel: vi.fn().mockRejectedValue(new Error('The model could not be loaded.')),
    });
    render(<ModelSelector />);

    fireEvent.click(await screen.findByRole('button', { name: /Moondream Parakeet Ultra/ }));

    expect(await screen.findByText('The model could not be loaded.')).toBeInTheDocument();
  });

  it('does nothing without the desktop bridge', async () => {
    render(<ModelSelector />);

    expect(
      await screen.findByText('The local models are only available in the desktop app.')
    ).toBeInTheDocument();
  });
});
