module.exports = {
  testEnvironment: 'node',
  testMatch: ['**/tests/unit/**/*.test.js', '**/tests/integration/**/*.test.js'],
  verbose: true,
  testTimeout: 20000,
  clearMocks: true,
  restoreMocks: true
};

