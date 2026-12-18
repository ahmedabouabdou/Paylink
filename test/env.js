// Loaded before the application modules, which read process.env on import.
// The defaults are the throwaway services of docker-compose.test.yml. Their
// ports differ from the development stack, which the suite must never touch.
const admin = (process.env.TEST_DATABASE_URL ??=
  'postgresql://paylink:change_me@localhost:55432/paylink');
process.env.TEST_RABBITMQ_URL ??= 'amqp://paylink:change_me@localhost:55672';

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
