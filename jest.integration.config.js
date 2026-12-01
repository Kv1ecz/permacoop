// T3 de V&V: configuração separada para os testes de INTEGRAÇÃO.
// Eles usam o PostgreSQL de verdade (docker compose) e um banco próprio,
// `permacoop_integration`, para não interferir no banco dos testes E2E.
module.exports = {
  moduleFileExtensions: ['js', 'ts'],
  rootDir: '.',
  modulePaths: ['<rootDir>/'],
  testRegex: 'test/integration/.*\\.integration\\.ts$',
  transform: {
    '^.+\\.(t|j)s$': 'ts-jest'
  },
  testEnvironment: 'node',
  globalSetup: '<rootDir>/test/integration/global-setup.js',
  testTimeout: 30000
};
