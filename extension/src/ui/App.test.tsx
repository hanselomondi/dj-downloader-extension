import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { newItem } from '../lib/crate';
import { type HelperStatus } from '../lib/status';
import { CONNECTED, fakeApi } from '../test/fakeApi';
import { App } from './App';

describe('App', () => {
  it('opens on the empty crate and checks the helper', async () => {
    const api = fakeApi();
    render(<App api={api} />);
    expect(screen.getByRole('heading', { name: 'CrateDigger' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Checking helper…' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Helper connected' })).toBeInTheDocument();
    expect(api.getHelperStatus).toHaveBeenCalledTimes(1);
  });

  it('opens Settings from the status badge', async () => {
    const user = userEvent.setup();
    render(<App api={fakeApi()} />);
    await user.click(await screen.findByRole('button', { name: 'Helper connected' }));
    const settings = screen.getByRole('tabpanel', { name: 'Settings' });
    const helper = within(settings).getByRole('region', { name: 'Helper' });
    expect(within(helper).getByRole('status')).toHaveTextContent('Helper connected');
    expect(helper).toHaveTextContent('Extensionv0.4.0Helperv0.4.0yt-dlp2026.12.12');
    expect(within(settings).getByRole('region', { name: 'Downloads' })).toBeInTheDocument();
    expect(within(helper).queryByRole('link')).not.toBeInTheDocument();
  });

  it('explains a missing helper, then finds it on Check again', async () => {
    const user = userEvent.setup();
    const api = fakeApi({ statuses: [{ state: 'not-installed' }, CONNECTED] });
    render(<App api={api} />);
    await user.click(await screen.findByRole('button', { name: 'Helper not found' }));
    const helper = screen.getByRole('region', { name: 'Helper' });
    expect(helper).toHaveTextContent(/run cratedigger-helper install/);
    expect(
      within(helper).getByRole('link', { name: 'Open the installation guide' }),
    ).toHaveAttribute('href', expect.stringContaining('docs/installation.md') as unknown);
    expect(helper).not.toHaveTextContent('Helperv');

    await user.click(within(helper).getByRole('button', { name: 'Check again' }));
    expect(await within(helper).findByRole('status')).toHaveTextContent('Helper connected');
    expect(api.getHelperStatus).toHaveBeenCalledTimes(2);
  });

  it('shows setup steps when the helper is missing on first run', async () => {
    const user = userEvent.setup();
    const api = fakeApi();
    let answer: (status: HelperStatus) => void = () => undefined;
    api.getHelperStatus.mockResolvedValueOnce({ state: 'not-installed' }).mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    render(<App api={api} />);
    const setup = await screen.findByRole('region', { name: 'Set up the CrateDigger helper' });
    expect(within(setup).getByRole('link', { name: 'installation guide' })).toHaveAttribute(
      'href',
      expect.stringContaining('docs/installation.md') as unknown,
    );
    expect(setup).toHaveTextContent(/cratedigger-helper install/);
    expect(screen.queryByText(/Your crate is empty/)).not.toBeInTheDocument();

    const check = within(setup).getByRole('button', { name: 'Check again' });
    await user.click(check);
    expect(within(setup).getByRole('button', { name: 'Checking…' })).toBeDisabled();
    answer(CONNECTED);
    expect(await screen.findByText(/Your crate is empty/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Set up the CrateDigger helper' })).toBeNull();
  });

  it('shows the helper version when the protocol does not match', async () => {
    const user = userEvent.setup();
    const api = fakeApi({
      statuses: [
        {
          state: 'incompatible',
          reason: 'helper-outdated',
          helperVersion: '0.1.0',
          protocolVersion: '0.9',
        },
      ],
    });
    render(<App api={api} />);
    await user.click(await screen.findByRole('button', { name: 'Helper outdated' }));
    const helper = screen.getByRole('region', { name: 'Helper' });
    expect(helper).toHaveTextContent('Helperv0.1.0');
    expect(helper).not.toHaveTextContent('yt-dlp');
  });

  it('disables Check again while a check runs', async () => {
    const user = userEvent.setup();
    const api = fakeApi();
    render(<App api={api} />);
    await user.click(await screen.findByRole('button', { name: 'Helper connected' }));
    let answer: (status: HelperStatus) => void = () => undefined;
    api.getHelperStatus.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const checkAgain = screen.getByRole('button', { name: 'Check again' });
    await user.click(checkAgain);
    expect(checkAgain).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Checking helper…' })).toBeInTheDocument();
    answer(CONNECTED);
    await waitFor(() => {
      expect(checkAgain).toBeEnabled();
    });
  });

  it('goes from the empty crate to Import, and counts songs in the tab', async () => {
    const user = userEvent.setup();
    const api = fakeApi();
    render(<App api={api} />);
    await user.click(await screen.findByRole('button', { name: 'Import songs' }));
    expect(screen.getByRole('tab', { name: 'Import' })).toHaveAttribute('aria-selected', 'true');
    act(() => {
      api.emit([newItem('a', { title: 'Water', artists: ['Tyla'], featuring: [] }, 1)]);
    });
    expect(screen.getByRole('tab', { name: 'Crate (1)' })).toBeInTheDocument();
  });

  it('has a History tab', async () => {
    const user = userEvent.setup();
    render(<App api={fakeApi()} />);
    await user.click(screen.getByRole('tab', { name: 'History' }));
    expect(await screen.findByText(/Nothing here yet/)).toBeInTheDocument();
  });

  it('turns crate actions off until the helper is connected', async () => {
    const water = newItem('a', { title: 'Water', artists: ['Tyla'], featuring: [] }, 1);
    render(<App api={fakeApi({ statuses: [{ state: 'not-installed' }], crate: [water] })} />);
    expect(await screen.findByText(/Connect the helper in Settings/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Find matches (1)' })).toBeDisabled();
  });

  it('ignores a status that arrives after it is gone', async () => {
    const api = fakeApi();
    const { unmount } = render(<App api={api} />);
    unmount();
    await Promise.resolve();
  });
});
