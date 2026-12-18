// Packages that ship only as ES modules. Jest 29 runs CommonJS, so they are
// compiled like our own sources.
const ESM_ONLY = [
  '@nestjs/typeorm',
  '@nestjs/schedule',
  '@nestjs/jwt',
  'promise-breaker',
];

/** Integration tests: real PostgreSQL and RabbitMQ, mock billers over HTTP. */
module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testRegex: 'test/.*\\.int-spec\\.ts$',
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: 'test/tsconfig.json' }],
    'node_modules.+\\.js$': '<rootDir>/test/esm-transformer.js',
  },
  transformIgnorePatterns: [
    `/node_modules/(?!(${ESM_ONLY.join('|')})/)`,
  ],
  testEnvironment: 'node',
  globalSetup: '<rootDir>/test/global-setup.js',
  globalTeardown: '<rootDir>/test/global-teardown.js',
  setupFiles: ['<rootDir>/test/env.js'],
  testTimeout: 60000,
  // The suites share one database and one set of mock billers.
  maxWorkers: 1,
};
