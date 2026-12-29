// Thin Chrome glue — covered by e2e/, excluded from unit coverage (see vitest.config.ts).
import { startBackground } from '../src/background/start';

export default defineBackground(() => {
  startBackground(chrome, indexedDB);
});
