import React from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/ui/utils/cn';
import { DETAILS_KEY } from './actions/labels';

const key = 'page.terminal.security.signaturesPage.txData';

const TX_DESCRIPTION_RE = /^((?:0x[0-9a-fA-F]+|\d+)) wei to (0x[0-9a-fA-F]{40})(?: · nonce (\d+))?(?: · max fee per gas ((?:0x[0-9a-fA-F]+|\d+)) wei)?(?: · data (0x[0-9a-fA-F]*))?$/;

const MAX_UINT256_WORD = 'f'.repeat(64);
const ADDRESS_WORD_RE = /^0{24}(?!0{16})[0-9a-fA-F]{40}$/;
const SMALL_UINT_WORD_RE = /^0{16}[0-9a-fA-F]{48}$/;

export interface ParsedCalldataWord {
  index: number;
  rawWord: string;
  displayValue: string;
  isHex: boolean;
  isUnlimited: boolean;
}

export interface ParsedTxDescription {
  /** Unset when the transaction creates a contract. */
  to?: string;
  rawValueWei: string;
  /** In the chain's own token, without its symbol. */
  formattedValue: string;
  nonce?: string;
  rawMaxFeeWei?: string;
  formattedMaxFeeGwei?: string;
  rawData?: string;
  dataBytes?: number;
  selector?: string;
  words?: ParsedCalldataWord[];
}

function formatUnits(rawQuantity: string, decimals: number): string {
  try {
    const value = BigInt(rawQuantity);
    const divisor = BigInt(10) ** BigInt(decimals);
    const whole = value / divisor;
    const remainder = value % divisor;
    if (remainder === BigInt(0)) return whole.toString();
    const frac = remainder
      .toString()
      .padStart(decimals, '0')
      .replace(/0+$/, '');
    return `${whole.toString()}.${frac}`;
  } catch {
    return rawQuantity;
  }
}

function parseCalldataWord(rawWord: string, index: number): ParsedCalldataWord {
  const lower = rawWord.toLowerCase();
  if (lower === MAX_UINT256_WORD) {
    return {
      index,
      rawWord: `0x${lower}`,
      displayValue: BigInt(`0x${lower}`).toString(),
      isHex: false,
      isUnlimited: true,
    };
  }
  if (ADDRESS_WORD_RE.test(lower)) {
    return {
      index,
      rawWord: `0x${lower}`,
      displayValue: `0x${lower.slice(24)}`,
      isHex: true,
      isUnlimited: false,
    };
  }
  if (SMALL_UINT_WORD_RE.test(lower)) {
    return {
      index,
      rawWord: `0x${lower}`,
      displayValue: BigInt(`0x${lower}`).toString(),
      isHex: false,
      isUnlimited: false,
    };
  }
  return {
    index,
    rawWord: `0x${lower}`,
    displayValue: `0x${lower}`,
    isHex: true,
    isUnlimited: false,
  };
}

export function parseTxDescription(
  description: string
): ParsedTxDescription | null {
  const match = TX_DESCRIPTION_RE.exec(description);
  if (!match) return null;
  const [, rawValueWei, to, nonce, rawMaxFeeWei, rawData] = match;
  return describeTx({ to, rawValueWei, nonce, rawMaxFeeWei, rawData });
}

type RawTx = Partial<
  Record<'to' | 'value' | 'data' | 'nonce' | 'maxFeePerGas', string>
>;

/** A number of a transaction, given in hex or as a decimal, as a decimal. */
function toDecimal(quantity?: string): string | undefined {
  if (!quantity || quantity === '0x') return undefined;
  try {
    return BigInt(quantity).toString();
  } catch {
    return quantity;
  }
}

function readTx(tx: RawTx): ParsedTxDescription {
  return describeTx({
    to: tx.to || undefined,
    rawValueWei: toDecimal(tx.value) ?? '0',
    nonce: toDecimal(tx.nonce),
    rawMaxFeeWei: toDecimal(tx.maxFeePerGas),
    rawData: tx.data,
  });
}

function describeTx({
  to,
  rawValueWei,
  nonce,
  rawMaxFeeWei,
  rawData,
}: Pick<
  ParsedTxDescription,
  'to' | 'rawValueWei' | 'nonce' | 'rawMaxFeeWei' | 'rawData'
>): ParsedTxDescription {
  const result: ParsedTxDescription = {
    to,
    rawValueWei,
    formattedValue: formatUnits(rawValueWei, 18),
    nonce,
    rawMaxFeeWei,
    formattedMaxFeeGwei: rawMaxFeeWei
      ? `${formatUnits(rawMaxFeeWei, 9)} Gwei`
      : undefined,
  };

  if (rawData && rawData.length > 2) {
    const hexBody = rawData.slice(2);
    result.rawData = rawData;
    result.dataBytes = hexBody.length / 2;
    if (hexBody.length >= 8) {
      result.selector = `0x${hexBody.slice(0, 8).toLowerCase()}`;
      const argsHex = hexBody.slice(8);
      if (argsHex.length > 0 && argsHex.length % 64 === 0) {
        const wordCount = argsHex.length / 64;
        if (wordCount <= 16) {
          const words: ParsedCalldataWord[] = [];
          for (let i = 0; i < wordCount; i += 1) {
            words.push(
              parseCalldataWord(argsHex.slice(i * 64, (i + 1) * 64), i)
            );
          }
          result.words = words;
        }
      }
    }
  }

  return result;
}

/** A transaction nothing more is known about, field by field. */
export const TxSummary = ({
  tx,
  description,
  symbol,
}: {
  tx?: RawTx;
  /** The request's own summary, for when the transaction is not at hand. */
  description?: string;
  /** The chain's own token. */
  symbol?: string;
}) => {
  const { t } = useTranslation();

  const parsed = tx ? readTx(tx) : parseTxDescription(description ?? '');
  if (!parsed) {
    return description ? (
      <p className="m-0 break-words whitespace-pre-wrap">{description}</p>
    ) : null;
  }

  return (
    <>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-16 gap-y-8">
        <dt className="whitespace-nowrap font-medium text-term-text-foot">
          {t(`${key}.to`)}
        </dt>
        <dd
          className={cn(
            'min-w-0 text-right font-medium text-term-title-1 break-all',
            parsed.to && 'font-mono text-term-caption-1'
          )}
        >
          {parsed.to ?? t(`${DETAILS_KEY}.contractCreation`)}
        </dd>
        <dt className="whitespace-nowrap font-medium text-term-text-foot">
          {t(`${key}.value`)}
        </dt>
        <dd className="flex min-w-0 flex-col items-end gap-2 text-right">
          <span className="font-medium text-term-title-1">
            {[parsed.formattedValue, symbol].filter(Boolean).join(' ')}
          </span>
          <span className="font-mono text-term-caption-1 font-normal text-term-text-foot">
            {parsed.rawValueWei} wei
          </span>
        </dd>
        {parsed.nonce !== undefined && (
          <>
            <dt className="whitespace-nowrap font-medium text-term-text-foot">
              {t(`${key}.nonce`)}
            </dt>
            <dd className="min-w-0 text-right font-medium text-term-title-1">
              {parsed.nonce}
            </dd>
          </>
        )}
        {parsed.formattedMaxFeeGwei && (
          <>
            <dt className="whitespace-nowrap font-medium text-term-text-foot">
              {t(`${key}.maxFeePerGas`)}
            </dt>
            <dd className="flex min-w-0 flex-col items-end gap-2 text-right">
              <span className="font-medium text-term-title-1">
                {parsed.formattedMaxFeeGwei}
              </span>
              <span className="font-mono text-term-caption-1 font-normal text-term-text-foot">
                {parsed.rawMaxFeeWei} wei
              </span>
            </dd>
          </>
        )}
      </dl>

      {parsed.rawData && (
        <div className="flex flex-col gap-12 border-t border-solid border-term-line pt-12">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-16 gap-y-8">
            {parsed.selector && (
              <>
                <dt className="whitespace-nowrap font-medium text-term-text-foot">
                  {t(`${key}.methodId`)}
                </dt>
                <dd className="min-w-0 text-right font-mono text-term-caption-1 font-medium text-term-title-1">
                  {parsed.selector}
                </dd>
              </>
            )}
            {parsed.dataBytes !== undefined && (
              <>
                <dt className="whitespace-nowrap font-medium text-term-text-foot">
                  {t(`${key}.dataSize`)}
                </dt>
                <dd className="min-w-0 text-right font-medium text-term-title-1">
                  {t(`${key}.bytes`, { count: parsed.dataBytes })}
                </dd>
              </>
            )}
            {parsed.words?.map((word) => (
              <React.Fragment key={word.index}>
                <dt className="whitespace-nowrap font-medium text-term-text-foot">
                  {t(`${key}.param`, { index: word.index })}
                </dt>
                <dd className="flex min-w-0 flex-col items-end gap-2 text-right">
                  <span
                    className={cn(
                      'font-medium text-term-title-1 break-all',
                      word.isHex && 'font-mono text-term-caption-1'
                    )}
                  >
                    {word.displayValue}
                  </span>
                  {word.isUnlimited && (
                    <span className="rounded-term-element bg-term-red-bg-1 px-6 py-2 text-term-caption-1 font-bold text-term-red-default">
                      {t(
                        'page.terminal.security.signaturesPage.typedData.unlimited'
                      )}
                    </span>
                  )}
                </dd>
              </React.Fragment>
            ))}
          </dl>

          <details className="border-t border-solid border-term-line pt-8">
            <summary className="cursor-pointer text-term-caption-1 font-medium text-term-text-foot hover:text-term-title-1">
              {t(`${key}.rawCalldata`)}
            </summary>
            <pre className="mt-8 max-h-[200px] overflow-auto rounded-term-element bg-term-card-bg-input p-10 font-mono text-term-caption-1 text-term-text-body whitespace-pre-wrap break-all">
              {parsed.rawData}
            </pre>
          </details>
        </div>
      )}
    </>
  );
};
