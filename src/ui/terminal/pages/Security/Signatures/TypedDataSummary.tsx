import React from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/ui/utils/cn';
import { DETAILS_KEY } from './actions/labels';

const key = 'page.terminal.security.signaturesPage.typedData';

const DESCRIPTION_RE = /^Domain (.*?) · contract (.*?) · ([\s\S]+)$/;
const HEX_VALUE_RE = /^0x[0-9a-fA-F]{8,}$/;
const UNIX_SECONDS_RE = /^\d{10}$/;

const MAX_UINT256_DEC =
  '115792089237316195423570985008687907853269984665640564039457584007913129639935';
const MAX_UINT160_DEC = '1461501637330902918203684832716283019655932542975';
const MAX_UINT256_HEX = `0x${'f'.repeat(64)}`;
const MAX_UINT160_HEX = `0x${'f'.repeat(40)}`;

const AMOUNT_KEYS = new Set(['value', 'amount', 'allowed', 'maxamount']);
const TIMESTAMP_KEYS = new Set([
  'deadline',
  'expiration',
  'sigdeadline',
  'expiry',
  'validbefore',
  'validafter',
]);

export interface ParsedTypedDataField {
  key: string;
  rawValue: string;
  isHex: boolean;
  isUnlimited: boolean;
  formattedUtc?: string;
}

export interface ParsedTypedDataDescription {
  isV1?: boolean;
  domainName: string | null;
  verifyingContract: string | null;
  version?: string;
  primaryType?: string;
  rawMessage: string;
  fields: ParsedTypedDataField[] | null;
  prettyJson: string | null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUnlimitedValue(leafKey: string, rawValue: string): boolean {
  if (!AMOUNT_KEYS.has(leafKey.toLowerCase())) return false;
  const normalized = rawValue.trim().toLowerCase();
  return (
    normalized === MAX_UINT256_DEC ||
    normalized === MAX_UINT160_DEC ||
    normalized === MAX_UINT256_HEX ||
    normalized === MAX_UINT160_HEX
  );
}

function formatUtcTimestamp(
  leafKey: string,
  rawValue: string
): string | undefined {
  if (!TIMESTAMP_KEYS.has(leafKey.toLowerCase())) return undefined;
  const trimmed = rawValue.trim();
  if (!UNIX_SECONDS_RE.test(trimmed)) return undefined;
  const seconds = Number(trimmed);
  if (!Number.isSafeInteger(seconds) || seconds < 1_000_000_000) {
    return undefined;
  }
  const date = new Date(seconds * 1000);
  if (Number.isNaN(date.getTime())) return undefined;
  return `${date.toISOString().replace('T', ' ').slice(0, 19)} UTC`;
}

function flattenFields(
  obj: Record<string, unknown>,
  prefix = '',
  depth = 0
): ParsedTypedDataField[] {
  const result: ParsedTypedDataField[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (isPlainObject(v) && depth < 4 && Object.keys(v).length > 0) {
      result.push(...flattenFields(v, path, depth + 1));
      continue;
    }
    const rawValue =
      typeof v === 'string'
        ? v
        : typeof v === 'number' || typeof v === 'boolean'
        ? String(v)
        : v === null || v === undefined
        ? String(v)
        : JSON.stringify(v);
    result.push({
      key: path,
      rawValue,
      isHex: HEX_VALUE_RE.test(rawValue),
      isUnlimited: isUnlimitedValue(k, rawValue),
      formattedUtc: formatUtcTimestamp(k, rawValue),
    });
  }
  return result;
}

function readTypedDataV1Array(raw: string): ParsedTypedDataDescription | null {
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data) || data.length === 0) return null;
    const fields: ParsedTypedDataField[] = [];
    for (const item of data) {
      if (!isPlainObject(item) || typeof item.name !== 'string') return null;
      const v = item.value;
      const rawValue =
        typeof v === 'string'
          ? v
          : typeof v === 'number' || typeof v === 'boolean'
          ? String(v)
          : v === null || v === undefined
          ? String(v)
          : JSON.stringify(v);
      fields.push({
        key: item.name,
        rawValue,
        isHex: HEX_VALUE_RE.test(rawValue),
        isUnlimited: isUnlimitedValue(item.name, rawValue),
        formattedUtc: formatUtcTimestamp(item.name, rawValue),
      });
    }
    return {
      isV1: true,
      domainName: null,
      verifyingContract: null,
      rawMessage: raw,
      fields,
      prettyJson: JSON.stringify(data, null, 2),
    };
  } catch {
    return null;
  }
}

export function parseTypedDataDescription(
  description: string
): ParsedTypedDataDescription | null {
  const match = DESCRIPTION_RE.exec(description);
  if (!match) return readTypedDataV1Array(description);
  const [, rawDomainName, rawContract, rawMessage] = match;
  const domainName =
    rawDomainName && rawDomainName !== 'unspecified' ? rawDomainName : null;
  const verifyingContract =
    rawContract && rawContract !== 'unspecified' ? rawContract : null;

  try {
    const parsed: unknown = JSON.parse(rawMessage);
    if (isPlainObject(parsed)) {
      return {
        domainName,
        verifyingContract,
        rawMessage,
        fields: flattenFields(parsed),
        prettyJson: JSON.stringify(parsed, null, 2),
      };
    }
  } catch {
    // Non-JSON plain text summary (e.g. dev fixtures) falls through cleanly.
  }

  return {
    domainName,
    verifyingContract,
    rawMessage,
    fields: null,
    prettyJson: null,
  };
}

const textOf = (value: unknown): string | undefined =>
  typeof value === 'string' || typeof value === 'number'
    ? String(value) || undefined
    : undefined;

function readTypedData(json: string): ParsedTypedDataDescription | null {
  const v1 = readTypedDataV1Array(json);
  if (v1) return { ...v1, prettyJson: null };
  try {
    const data: unknown = JSON.parse(json);
    if (!isPlainObject(data) || !isPlainObject(data.message)) return null;
    const domain = isPlainObject(data.domain) ? data.domain : {};
    return {
      domainName: textOf(domain.name) ?? null,
      verifyingContract: textOf(domain.verifyingContract) ?? null,
      version: textOf(domain.version),
      primaryType: textOf(data.primaryType),
      rawMessage: '',
      fields: flattenFields(data.message),
      prettyJson: null,
    };
  } catch {
    return null;
  }
}

/** Typed data nothing more is known about, field by field. */
export const TypedDataSummary = ({
  json,
  description,
}: {
  json?: string;
  /** The request's own summary, for when the data is not at hand. */
  description?: string;
}) => {
  const { t } = useTranslation();

  const parsed =
    (json ? readTypedData(json) : null) ??
    parseTypedDataDescription(description ?? '');
  if (!parsed) {
    return description ? (
      <p className="m-0 break-words whitespace-pre-wrap">{description}</p>
    ) : null;
  }

  return (
    <>
      {!parsed.isV1 && (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-16 gap-y-8">
          <dt className="whitespace-nowrap font-medium text-term-text-foot">
            {t(`${key}.domain`)}
          </dt>
          <dd
            className={cn(
              'min-w-0 text-right font-medium',
              parsed.domainName ? 'text-term-title-1' : 'text-term-text-foot'
            )}
          >
            {parsed.domainName ?? t(`${key}.unspecified`)}
          </dd>
          {parsed.version && (
            <>
              <dt className="whitespace-nowrap font-medium text-term-text-foot">
                {t(`${DETAILS_KEY}.version`)}
              </dt>
              <dd className="min-w-0 text-right font-medium text-term-title-1">
                {parsed.version}
              </dd>
            </>
          )}
          {parsed.primaryType && (
            <>
              <dt className="whitespace-nowrap font-medium text-term-text-foot">
                {t('page.signTx.primaryType')}
              </dt>
              <dd className="min-w-0 text-right font-medium text-term-title-1 break-all">
                {parsed.primaryType}
              </dd>
            </>
          )}
          <dt className="whitespace-nowrap font-medium text-term-text-foot">
            {t(`${key}.verifyingContract`)}
          </dt>
          <dd
            className={cn(
              'min-w-0 text-right font-medium',
              parsed.verifyingContract
                ? 'font-mono text-term-caption-1 text-term-title-1 break-all'
                : 'text-term-text-foot'
            )}
          >
            {parsed.verifyingContract ?? t(`${key}.unspecified`)}
          </dd>
        </dl>
      )}

      {parsed.fields && parsed.fields.length > 0 ? (
        <dl
          className={cn(
            'grid grid-cols-[auto_minmax(0,1fr)] gap-x-16 gap-y-8',
            !parsed.isV1 && 'border-t border-solid border-term-line pt-12'
          )}
        >
          {parsed.fields.map((field) => (
            <React.Fragment key={field.key}>
              <dt className="whitespace-nowrap font-medium text-term-text-foot">
                {field.key}
              </dt>
              <dd className="flex min-w-0 flex-col items-end gap-2 text-right">
                <span
                  className={cn(
                    'font-medium text-term-title-1 break-all',
                    field.isHex && 'font-mono text-term-caption-1'
                  )}
                >
                  {field.rawValue}
                </span>
                {field.isUnlimited && (
                  <span className="rounded-term-element bg-term-red-bg-1 px-6 py-2 text-term-caption-1 font-bold text-term-red-default">
                    {t(`${key}.unlimited`)}
                  </span>
                )}
                {field.formattedUtc && (
                  <span className="text-term-caption-1 font-normal text-term-text-foot">
                    {field.formattedUtc}
                  </span>
                )}
              </dd>
            </React.Fragment>
          ))}
        </dl>
      ) : parsed.rawMessage ? (
        <p className="border-t border-solid border-term-line pt-12 text-term-body-14 text-term-text-body">
          {parsed.rawMessage}
        </p>
      ) : null}

      {parsed.prettyJson && (
        <details className="border-t border-solid border-term-line pt-8">
          <summary className="cursor-pointer text-term-caption-1 font-medium text-term-text-foot hover:text-term-title-1">
            {t(`${key}.rawMessage`)}
          </summary>
          <pre className="mt-8 max-h-[200px] overflow-auto rounded-term-element bg-term-card-bg-input p-10 font-mono text-term-caption-1 text-term-text-body whitespace-pre-wrap break-all">
            {parsed.prettyJson}
          </pre>
        </details>
      )}
    </>
  );
};
