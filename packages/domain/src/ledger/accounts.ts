/**
 * Accounts are strings: "<type>" or "<type>:<key>".
 *   platform_revenue            what the platform earns
 *   driver_payable:drv_1        what the platform owes a driver (credit balance)
 *   driver_cash_receivable:drv_1 cash the driver collected on the platform's behalf (debit)
 *   provider_clearing           money in flight with a payment provider
 *   passenger_wallet:pax_1      pre-paid balance held for a passenger
 */
export type AccountType = 'platform_revenue' | 'driver_payable' | 'driver_cash_receivable' | 'provider_clearing' | 'passenger_wallet' | 'operating_expense';

export type AccountRef = string;

export const account = (type: AccountType, key?: string): AccountRef => (key === undefined ? type : `${type}:${key}`);

export const driverPayable = (driverId: string) => account('driver_payable', driverId);
export const driverCashReceivable = (driverId: string) => account('driver_cash_receivable', driverId);
export const PROVIDER_CLEARING = account('provider_clearing');
export const PLATFORM_REVENUE = account('platform_revenue');

export function parseAccount(ref: string): { type: AccountType; key: string | null } {
  const i = ref.indexOf(':');
  const type = (i === -1 ? ref : ref.slice(0, i)) as AccountType;
  const known: AccountType[] = ['platform_revenue', 'driver_payable', 'driver_cash_receivable', 'provider_clearing', 'passenger_wallet', 'operating_expense'];
  if (!known.includes(type)) throw new Error(`unknown account type in '${ref}'`);
  return { type, key: i === -1 ? null : ref.slice(i + 1) };
}

export const ALL_ACCOUNT_TYPES: readonly AccountType[] = ['platform_revenue', 'driver_payable', 'driver_cash_receivable', 'provider_clearing', 'passenger_wallet', 'operating_expense'];
