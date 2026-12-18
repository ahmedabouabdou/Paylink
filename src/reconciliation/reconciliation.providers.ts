import { PaymentStatusService } from '../payment/payment-status.service';
import { WalletService } from '../wallet/wallet.service';
import { ReconciliationService } from './reconciliation.service';

// PaymentStatusService is the only way to change a payment. It is stateless,
// so both processes can hold an instance without loading the payment API.
export const RECONCILIATION_PROVIDERS = [
  ReconciliationService,
  PaymentStatusService,
  WalletService,
];
