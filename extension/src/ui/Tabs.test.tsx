import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import { Tabs } from './Tabs';

function Harness() {
  const [selected, setSelected] = useState<'a' | 'b' | 'c'>('a');
  return (
    <Tabs
      label="Sections"
      selected={selected}
      onSelect={setSelected}
      tabs={[
        { id: 'a', label: 'Alpha', content: <p>alpha content</p> },
        { id: 'b', label: 'Beta', content: <p>beta content</p> },
        { id: 'c', label: 'Gamma', content: <p>gamma content</p> },
      ]}
    />
  );
}

describe('Tabs', () => {
  it('shows only the selected panel and links tabs to panels', () => {
    render(<Harness />);
    const alpha = screen.getByRole('tab', { name: 'Alpha' });
    expect(alpha).toHaveAttribute('aria-selected', 'true');
    expect(alpha).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('tab', { name: 'Beta' })).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('tabpanel', { name: 'Alpha' })).toHaveTextContent('alpha content');
    expect(screen.queryByText('beta content')).not.toBeInTheDocument();
  });

  it('switches on click', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('tab', { name: 'Beta' }));
    expect(screen.getByRole('tabpanel', { name: 'Beta' })).toHaveTextContent('beta content');
  });

  it('moves with the arrow keys, Home and End, wrapping around', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('tab', { name: 'Alpha' }));
    const selected = () => screen.getByRole('tab', { selected: true });

    await user.keyboard('{ArrowLeft}');
    expect(selected()).toHaveTextContent('Gamma');
    expect(selected()).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(selected()).toHaveTextContent('Alpha');
    await user.keyboard('{ArrowRight}');
    expect(selected()).toHaveTextContent('Beta');
    await user.keyboard('{End}');
    expect(selected()).toHaveTextContent('Gamma');
    await user.keyboard('{ArrowRight}');
    expect(selected()).toHaveTextContent('Alpha');
    await user.keyboard('{ArrowRight}{ArrowLeft}');
    expect(selected()).toHaveTextContent('Alpha');
    await user.keyboard('{End}{Home}');
    expect(selected()).toHaveTextContent('Alpha');
    await user.keyboard('x');
    expect(selected()).toHaveTextContent('Alpha');
  });
});
