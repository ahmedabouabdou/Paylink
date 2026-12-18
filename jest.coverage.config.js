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

// The unit tests of package.json, started from this folder. Jest reads the paths
// of collectCoverageFrom from the root of each project, and with "src" as the
// root none of them matched, so the unit tests did not count.
const { testRegex, transform, moduleFileExtensions, testEnvironment } =
  require('./package.json').jest;
const unit = {
  rootDir: __dirname,
  roots: ['<rootDir>/src'],
  testRegex,
  transform,
  moduleFileExtensions,
  testEnvironment,
};

/** Unit and integration tests together, with one merged coverage report. */
module.exports = {
  projects: [unit, '<rootDir>/jest.integration.config.js'],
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
