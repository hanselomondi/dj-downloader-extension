// Thin mount glue — covered by e2e/, excluded from unit coverage (see vitest.config.ts).
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from '../../src/ui/App';
import { createPanelApi } from '../../src/ui/api';
import '../../src/ui/styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Side panel root element missing');

createRoot(root).render(
  <StrictMode>
    <App api={createPanelApi(chrome)} />
  </StrictMode>,
);
