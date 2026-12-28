import { randomUUID } from 'node:crypto';

/** ids look like `trip_9f1c…` — readable in logs, unguessable in practice. */
export const newId = (prefix: string) => `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
export const isId = (prefix: string, value: unknown): value is string => typeof value === 'string' && value.startsWith(`${prefix}_`) && value.length <= prefix.length + 21;
