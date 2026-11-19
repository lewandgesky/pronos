/**
 * ADR-05 / §9: payment providers sit behind this interface. MoneyFusion is one implementation,
 * MockPaymentProvider serves dev and CI. Amounts are integer XAF.
 */
export interface CreatePaymentInput {
  /** Our idempotency key (payments.order_id). */
  orderId: string;
  amountXaf: number;
  /** E.164. Sent to the provider, never logged or stored (INV-03). */
  phone: string;
  returnUrl: string;
  webhookUrl: string;
  metadata: Record<string, string>;
}

export interface CreatePaymentResult {
  providerRef: string;
  paymentUrl: string;
}

export type ProviderPaymentStatus = 'pending' | 'confirmed' | 'failed';

export interface VerifyPaymentResult {
  status: ProviderPaymentStatus;
  amountXaf: number;
}

export interface PaymentProvider {
  createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult>;
  verifyPayment(providerRef: string): Promise<VerifyPaymentResult>;
}
