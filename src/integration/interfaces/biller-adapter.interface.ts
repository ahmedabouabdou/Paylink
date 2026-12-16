export type BillerSubmissionStatus =
  | 'COMPLETED'
  | 'FAILED'
  | 'PENDING'
  | 'UNKNOWN';

export interface BillerStatusRequest {
  paymentReference: string;
  billerReference?: string;
}

export interface BillerInquiryRequest {
  billerId: string;
  serviceId: string;
  customerInput: Record<string, string>;
}

export interface BillInfo {
  amountDue: string;
  billerReference: string;
}

export interface BillerPaymentRequest {
  paymentId: string;
  paymentReference: string;
  billerId: string;
  serviceId: string;
  amount: string;
  customerInput: Record<string, string>;
}

export interface BillerSubmissionResult {
  status: BillerSubmissionStatus;
  billerReference?: string;
  message?: string;
  response?: Record<string, unknown>;
}

export interface BillerAdapter {
  readonly providerCode: string;
  queryStatus(
    request: BillerStatusRequest,
  ): Promise<BillerSubmissionResult>;
  inquire(request: BillerInquiryRequest): Promise<BillInfo>;

  submitPayment(
    request: BillerPaymentRequest,
  ): Promise<BillerSubmissionResult>;
}