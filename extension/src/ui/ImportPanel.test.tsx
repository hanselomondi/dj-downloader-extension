import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { fakeApi } from '../test/fakeApi';
import { ImportPanel } from './ImportPanel';

function setup(api = fakeApi()) {
  render(<ImportPanel api={api} />);
  return { api, user: userEvent.setup(), box: screen.getByLabelText('Song list') };
}

describe('ImportPanel', () => {
  it('adds the songs it can read and leaves the rest to fix', async () => {
    const { api, user, box } = setup();
    expect(box).toHaveAccessibleDescription(/One song per line/);
    await user.type(box, '- Water - Tyla{enter}Calm Down{enter}- Peru - Fireboy DML, Ed Sheeran');
    await user.click(screen.getByRole('button', { name: 'Add to crate' }));
    expect(api.addTracks).toHaveBeenCalledWith([
      { title: 'Water', artists: ['Tyla'], featuring: [] },
      { title: 'Peru', artists: ['Fireboy DML', 'Ed Sheeran'], featuring: [] },
    ]);
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Added 2 songs to your crate.');
    expect(status).toHaveTextContent("1 line couldn't be read and is left in the box to fix:");
    expect(status).toHaveTextContent('Line 2: Calm Down. Write it as "Song - Artist".');
    expect(box).toHaveValue('Calm Down');
  });

  it('mentions songs that were already in the crate', async () => {
    const api = fakeApi();
    api.addTracks.mockResolvedValueOnce({ added: 0, duplicates: 2 });
    const { user, box } = setup(api);
    await user.type(box, 'Water - Tyla{enter}Rush - Ayra Starr');
    await user.click(screen.getByRole('button', { name: 'Add to crate' }));
    expect(screen.getByRole('status')).toHaveTextContent(
      'No new songs added. 2 songs were already there.',
    );
    expect(box).toHaveValue('');

    api.addTracks.mockResolvedValueOnce({ added: 1, duplicates: 1 });
    await user.type(box, 'Water - Tyla{enter}Rush - Ayra Starr');
    await user.click(screen.getByRole('button', { name: 'Add to crate' }));
    expect(screen.getByRole('status')).toHaveTextContent(
      'Added 1 song to your crate. 1 song was already there.',
    );
  });

  it('reports lines when nothing could be read', async () => {
    const { api, user, box } = setup();
    await user.type(box, 'one{enter}two');
    await user.click(screen.getByRole('button', { name: 'Add to crate' }));
    expect(api.addTracks).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent(
      "No new songs added.2 lines couldn't be read and are left in the box to fix:",
    );
  });

  it('asks for something to import', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: 'Add to crate' }));
    expect(screen.getByRole('status')).toHaveTextContent('Paste at least one song.');
  });

  it('reports a failure and keeps the text', async () => {
    const api = fakeApi();
    api.addTracks.mockRejectedValueOnce(new Error('worker gone')).mockRejectedValueOnce('odd');
    const { user, box } = setup(api);
    await user.type(box, 'Water - Tyla');
    await user.click(screen.getByRole('button', { name: 'Add to crate' }));
    expect(screen.getByRole('status')).toHaveTextContent("Couldn't add the songs: worker gone");
    expect(box).toHaveValue('Water - Tyla');
    await user.click(screen.getByRole('button', { name: 'Add to crate' }));
    expect(screen.getByRole('status')).toHaveTextContent("Couldn't add the songs: odd");
  });
});
