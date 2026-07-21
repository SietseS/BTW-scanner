import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // De unit tests zijn DOM-vrij; setup.ts polyfillt indexedDB, localStorage
    // en Blob. Views worden end-to-end getest met Playwright (e2e/).
    environment: 'node',
    setupFiles: ['src/test/setup.ts'],
    include: ['src/**/*.test.ts'],
    // Verzonnen privékaarten voor de tests — de échte staan in een lokaal,
    // gitignored .env-bestand (VITE_EXCLUDED_CARDS). Zo bevatten de tests geen
    // echte kaartnummers en draaien ze deterministisch, ook zonder .env.
    env: {
      VITE_EXCLUDED_CARDS: '1234:Testbank ••1234 (privé);5678:Testkaart ••5678 (privé)',
    },
  },
});
