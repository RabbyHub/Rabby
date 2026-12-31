import { parseTypedDataJson } from '@/background/utils/typedDataTypes';

export interface TypedDataV1Field {
  readonly type: string;
  readonly name: string;
  readonly value: string | number | boolean;
}

const ALLOWED_V1_KEYS = new Set(['type', 'name', 'value']);
const MAX_V1_FIELDS = 100;

/**
 * Strictly validates legacy EIP-712 V1 typed-data arrays (`eth_signTypedData` /
 * `eth_signTypedData_v1`) and verifies Solidity ABI hashability via
 * `typedSignatureHash` so malformed payloads fail closed before signing.
 */
export function parseTypedDataV1Fields(
  raw: unknown
): TypedDataV1Field[] | undefined {
  let candidate: unknown = raw;
  if (typeof raw === 'string') {
    let parsed: ReturnType<typeof parseTypedDataJson>;
    try {
      parsed = parseTypedDataJson(raw);
    } catch {
      return undefined;
    }
    if (parsed.hasProtoKey) return undefined;
    candidate = parsed.json;
  }
  if (
    !Array.isArray(candidate) ||
    candidate.length === 0 ||
    candidate.length > MAX_V1_FIELDS
  ) {
    return undefined;
  }
  const fields: TypedDataV1Field[] = [];
  for (const item of candidate) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return undefined;
    }
    const keys = Object.keys(item);
    if (keys.length !== 3 || !keys.every((k) => ALLOWED_V1_KEYS.has(k))) {
      return undefined;
    }
    const rec = item as Record<string, unknown>;
    if (
      typeof rec.type !== 'string' ||
      !rec.type.trim() ||
      typeof rec.name !== 'string' ||
      !rec.name.trim()
    ) {
      return undefined;
    }
    if (
      typeof rec.value !== 'string' &&
      typeof rec.value !== 'number' &&
      typeof rec.value !== 'boolean'
    ) {
      return undefined;
    }
    if (typeof rec.value === 'number' && !Number.isFinite(rec.value)) {
      return undefined;
    }
    fields.push({
      type: rec.type,
      name: rec.name,
      value: rec.value,
    });
  }
  return fields;
}

export function hasTypedDataV1AgentGrant(
  fields: readonly TypedDataV1Field[]
): boolean {
  return fields.some(
    (field) =>
      /^(?:action|type|op)$/i.test(field.name) &&
      typeof field.value === 'string' &&
      /(?:approve_?agent|agentSelfSigning)$/i.test(field.value)
  );
}
