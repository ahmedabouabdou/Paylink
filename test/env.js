// Loaded before the application modules, which read process.env on import.
// There is deliberately no default: the suite recreates a database, so it must
// never reach a development stack by accident.
for (const name of ['TEST_DATABASE_URL', 'TEST_RABBITMQ_URL']) {
  if (!process.env[name]) {
    throw new Error(`Set ${name}, or run: npm run test:env:up (see README)`);
  }
}

const admin = process.env.TEST_DATABASE_URL;
const url = new URL(admin);
url.pathname = '/paylink_integration';

const ports = { electro: 4101, aqua: 4102, topup: 4103, gateway: 4104, app: 4100 };

Object.assign(process.env, {
  DATABASE_URL: url.toString(),
  RABBITMQ_URL: process.env.TEST_RABBITMQ_URL,
  EVENTS_QUEUE: 'paylink_events_integration',
  JWT_SECRET: 'integration-test-jwt-secret-0123456789abcdef',
  ELECTROCO_API_SECRET: 'integration-test-electroco-secret-0123456789',
  TOPUPNET_CALLBACK_SECRET: 'integration-test-topupnet-secret-0123456789',
  ADMIN_PHONE: '+201000000001',
  ADMIN_PASSWORD: 'Integration-Admin-1',
  ELECTROCO_URL: `http://localhost:${ports.electro}`,
  AQUACO_URL: `http://localhost:${ports.aqua}`,
  TOPUPNET_URL: `http://localhost:${ports.topup}`,
  NOTIFICATION_GATEWAY_URL: `http://localhost:${ports.gateway}`,
  ELECTROCO_PORT: String(ports.electro),
  AQUACO_PORT: String(ports.aqua),
  TOPUPNET_PORT: String(ports.topup),
  GATEWAY_PORT: String(ports.gateway),
  TOPUPNET_CALLBACK_URL: `http://localhost:${ports.app}/callbacks/topupnet`,
  TOPUPNET_CALLBACK_DELAY_MS: '300',
  // Retry delays in seconds, shortened so that hard case 5 ends quickly.
  NOTIFICATION_RETRY_SECONDS: '0,0,0',
  NOTIFICATION_POLL_MS: '200',
});

module.exports = { adminUrl: admin, ports };
