import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { App } from './App';

describe('App', () => {
  it('shows the product name and the empty-crate hint', () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: 'CrateDigger' })).toBeInTheDocument();
    expect(screen.getByText(/your crate is empty/i)).toBeInTheDocument();
  });
});
