/** The payment abstraction: a Daraja (M-Pesa) adapter plugs in here in Phase 8. */
export interface PaymentIntentRequest {
  intentId: string;
  amountMinor: number;
  currency: string;
  reference: string;
  phone: string | null;
}

export interface ProviderIntent {
  providerTransactionId: string;
  status: 'pending';
}

export abstract class PaymentProvider {
  abstract readonly name: string;
  /** Starts a collection. Nothing is "paid" until a verified callback or status query says so. */
  abstract createIntent(req: PaymentIntentRequest): Promise<ProviderIntent>;
}

/** Deterministic sandbox provider: a pending intent that only a signed webhook can settle. */
export class MockPaymentProvider extends PaymentProvider {
  readonly name = 'mock';
  async createIntent(req: PaymentIntentRequest): Promise<ProviderIntent> {
    return { providerTransactionId: `mock_${req.intentId}`, status: 'pending' };
  }
}
