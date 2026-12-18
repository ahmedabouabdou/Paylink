const DOMAIN = [
  'accounts',
  'biller',
  'configuration',
  'integration',
  'notifications',
  'payment',
  'reconciliation',
  'refunds',
  'wallet',
];
const minimum = { lines: 70 };

/** Unit and integration tests together, with one merged coverage report. */
module.exports = {
  projects: ['<rootDir>/package.json', '<rootDir>/jest.integration.config.js'],
  testTimeout: 60000,
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/**/*.spec.ts',
    // Wiring and schema, not domain logic.
    '!src/**/*.module.ts',
    '!src/database/migrations/**',
    '!src/**/main.ts',
    '!src/**/*.main.ts',
  ],
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'text-summary', 'lcov', 'json-summary'],
  // The build fails below 70% in any domain module (brief, NFR Testability).
  coverageThreshold: {
    global: minimum,
    ...Object.fromEntries(
      DOMAIN.map((module) => [`./src/${module}/`, minimum]),
    ),
  },
};
