import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { fakeApi } from '../test/fakeApi';
import { SettingsForm } from './SettingsForm';

async function renderLoaded(api = fakeApi()) {
  render(<SettingsForm api={api} />);
  const folder = await screen.findByLabelText('Output folder');
  return { api, folder, user: userEvent.setup() };
}

describe('SettingsForm', () => {
  it('shows a placeholder until settings load', async () => {
    render(<SettingsForm api={fakeApi()} />);
    expect(screen.getByText('Loading settings…')).toBeInTheDocument();
    await screen.findByLabelText('Output folder');
  });

  it('shows the saved settings', async () => {
    const api = fakeApi({ settings: { outputDir: '/music', format: 'mp3', bitrateKbps: 192 } });
    const { folder } = await renderLoaded(api);
    expect(folder).toHaveValue('/music');
    expect(screen.getByLabelText('Format')).toHaveValue('mp3');
    expect(screen.getByLabelText('MP3 quality')).toHaveValue('192');
  });

  it('saves valid settings', async () => {
    const { api, folder, user } = await renderLoaded();
    await user.type(folder, '~/Music/Crate');
    await user.selectOptions(screen.getByLabelText('MP3 quality'), '256');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(api.saveSettings).toHaveBeenCalledWith({
      outputDir: '~/Music/Crate',
      format: 'mp3',
      bitrateKbps: 256,
    });
    expect(screen.getByRole('status')).toHaveTextContent('Saved');

    // Editing again clears the confirmation.
    await user.type(folder, 'x');
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('refuses a missing or relative folder and explains why', async () => {
    const { api, folder, user } = await renderLoaded();
    const save = screen.getByRole('button', { name: 'Save' });
    await user.click(save);
    expect(folder).toHaveAccessibleDescription('Choose the folder your songs are saved in.');
    expect(folder).toHaveAttribute('aria-invalid', 'true');

    await user.type(folder, 'Music');
    await user.click(save);
    expect(folder).toHaveAccessibleDescription(/^Use a full path/);
    expect(api.saveSettings).not.toHaveBeenCalled();

    await user.clear(folder);
    await user.type(folder, '/music');
    await user.click(save);
    expect(folder).toHaveAttribute('aria-invalid', 'false');
    expect(folder).toHaveAccessibleDescription(/Full path of an existing folder/);
  });

  it('turns the quality off for MP4 and back on for MP3', async () => {
    const { api, folder, user } = await renderLoaded();
    const quality = screen.getByLabelText('MP3 quality');
    await user.selectOptions(screen.getByLabelText('Format'), 'mp4');
    expect(quality).toBeDisabled();
    expect(quality).toHaveAccessibleDescription('Only used for MP3.');
    await user.type(folder, '/videos');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(api.saveSettings).toHaveBeenCalledWith(expect.objectContaining({ format: 'mp4' }));

    await user.selectOptions(screen.getByLabelText('Format'), 'mp3');
    expect(quality).toBeEnabled();
  });

  it('reports a failed save', async () => {
    const api = fakeApi();
    api.saveSettings.mockRejectedValueOnce(new Error('QUOTA_BYTES quota exceeded'));
    const { folder, user } = await renderLoaded(api);
    await user.type(folder, '/music');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText("Couldn't save your settings: QUOTA_BYTES quota exceeded"),
    ).toBeInTheDocument();

    api.saveSettings.mockRejectedValueOnce('disk full');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText("Couldn't save your settings: disk full")).toBeInTheDocument();
  });

  it('ignores settings that load after it is gone', async () => {
    let finish: (value: never) => void = () => undefined;
    const api = fakeApi();
    api.loadSettings.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { unmount } = render(<SettingsForm api={api} />);
    unmount();
    finish({ outputDir: '/late', format: 'mp3', bitrateKbps: 320 } as never);
    await Promise.resolve();
  });
});
