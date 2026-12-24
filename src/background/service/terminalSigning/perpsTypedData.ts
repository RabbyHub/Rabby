import { z } from 'zod';

const unsafe = new Set(['__proto__', 'prototype', 'constructor']);

export function isPlainRecord(
  value: unknown
): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === null || proto === Object.prototype;
}

function checkKeys(value: unknown) {
  if (!value || typeof value !== 'object') return;
  if (!Array.isArray(value) && !isPlainRecord(value))
    throw new Error('Invalid Perps object');
  for (const [key, child] of Object.entries(value)) {
    if (unsafe.has(key)) throw new Error('Unsafe Perps key');
    checkKeys(child);
  }
}

const identifier = z
  .string()
  .min(1)
  .refine((name) => !unsafe.has(name));
const fields = z.array(z.strictObject({ name: identifier, type: identifier }));
const schema = z.object({
  types: z.record(identifier, fields),
  primaryType: identifier,
  domain: z.custom<Record<string, unknown>>(isPlainRecord),
  message: z.custom<Record<string, unknown>>(isPlainRecord),
});

function project(
  data: Record<string, unknown>,
  declared?: z.infer<typeof fields>
) {
  if (!declared?.length) throw new Error('Missing Perps type definition');
  const result: Record<string, unknown> = {};
  for (const { name } of declared) {
    if (
      !Object.prototype.hasOwnProperty.call(data, name) ||
      data[name] == null ||
      name in result
    ) {
      throw new Error('Invalid Perps field');
    }
    result[name] = data[name];
  }
  return result;
}

// The SDK submits the original action to Hyperliquid, but only declared fields
// belong in the EIP-712 payload verified by the terminal keyring executor.
export function canonicalizePerpsTypedData(typedData: unknown) {
  if (!isPlainRecord(typedData)) throw new Error('Invalid Perps typed data');
  checkKeys(typedData);
  const { types, primaryType, domain, message } = schema.parse(typedData);
  if (
    [message.type, message.action, message.op].some(
      (value) =>
        typeof value === 'string' &&
        /(?:approve_?agent|agentSelfSigning)$/i.test(value)
    )
  ) {
    throw new Error('Perps agent authorization unavailable');
  }
  const canonical = {
    types,
    primaryType,
    domain: project(domain, types.EIP712Domain),
    message: project(message, types[primaryType]),
  };
  const raw = canonical.domain.chainId;
  const chainId = Number(raw);
  if (
    (typeof raw !== 'number' && typeof raw !== 'string') ||
    !Number.isSafeInteger(chainId) ||
    chainId <= 0
  ) {
    throw new Error('Invalid Perps chain');
  }
  return { canonical, chainId };
}

export function createSerialAsyncQueue() {
  let tail = Promise.resolve();
  return <T>(task: () => Promise<T>) => {
    const result = tail.then(task);
    tail = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  };
}
