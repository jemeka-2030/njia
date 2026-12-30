import { z } from 'zod';

/** Kenyan phone numbers in any common form → E.164. */
export function normalizeKePhone(value: string): string {
  const digits = value.replace(/[\s\-()]/g, '');
  if (/^\+254[17]\d{8}$/.test(digits)) return digits;
  if (/^0[17]\d{8}$/.test(digits)) return `+254${digits.slice(1)}`;
  if (/^254[17]\d{8}$/.test(digits)) return `+${digits}`;
  throw new Error('Enter a valid Kenyan mobile number, e.g. 0712 345 678');
}

export const phoneSchema = z.string().transform((v, ctx) => {
  try {
    return normalizeKePhone(v);
  } catch (e) {
    ctx.addIssue({ code: 'custom', message: (e as Error).message });
    return z.NEVER;
  }
});

export const OtpRequestSchema = z.object({ phone: phoneSchema, role: z.enum(['passenger', 'driver']).default('passenger'), inviteCode: z.string().min(3).max(64).optional() });
export type OtpRequest = z.infer<typeof OtpRequestSchema>;

export const OtpVerifySchema = z.object({
  phone: phoneSchema,
  code: z.string().regex(/^\d{4}$/, 'Enter the 4-digit code'),
  deviceId: z.string().min(4).max(128),
  platform: z.enum(['android', 'ios', 'web']).default('android'),
});
export type OtpVerify = z.infer<typeof OtpVerifySchema>;

export const RefreshSchema = z.object({ refreshToken: z.string().min(10) });
export type RefreshRequest = z.infer<typeof RefreshSchema>;
