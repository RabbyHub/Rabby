import React, { useMemo, useState } from 'react';
import type {
  ActionRequireData,
  ContractCallRequireData,
  ContractRequireData,
  ParsedTextActionData,
} from '@rabby-wallet/rabby-action';
import type {
  CreateKeyAction,
  VerifyAddressAction,
} from '@rabby-wallet/rabby-api/dist/types';
import { cn } from '@/ui/utils/cn';
import {
  ActionCard,
  ActionRow,
  AddressChip,
  ChainRow,
  ProtocolSubCard,
} from './ActionPrimitives';

export interface TextActionCardsProps {
  data: ParsedTextActionData | null;
  requireData: ActionRequireData | null;
  message: string;
  chainId: number;
}

function decodeHexMessage(
  message: string
): {
  decoded: string | null;
  isHex: boolean;
} {
  if (!/^0x[0-9a-fA-F]+$/.test(message) || message.length % 2 !== 0) {
    return { decoded: null, isHex: false };
  }
  const hex = message.slice(2);
  if (hex.length === 0) {
    return { decoded: '', isHex: true };
  }
  try {
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < hex.length; i += 2) {
      bytes[i / 2] = parseInt(hex.slice(i, i + 2), 16);
    }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    // Reject non-printable control characters (keep tab, LF, CR)
    // eslint-disable-next-line no-control-regex
    if (/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(text)) {
      return { decoded: null, isHex: true };
    }
    return { decoded: text, isHex: true };
  } catch {
    return { decoded: null, isHex: true };
  }
}

const ProtocolSiteActionCard: React.FC<{
  title: string;
  action: VerifyAddressAction | CreateKeyAction;
  message: string;
  chainId: number;
}> = ({ title, action, message, chainId }) => {
  const hasProtocol = Boolean(action.protocol?.name);
  const origins = action.allow_origins?.filter(Boolean) || [];

  return (
    <ActionCard title={title} rawContent={message}>
      <ActionRow
        label="Interact Dapp"
        value={
          hasProtocol ? (
            <span className="inline-flex items-center gap-6">
              {action.protocol?.logo_url && (
                <img
                  src={action.protocol.logo_url}
                  alt={action.protocol.name}
                  className="h-16 w-16 shrink-0 rounded-full"
                />
              )}
              <span className="truncate">{action.protocol?.name}</span>
            </span>
          ) : (
            <span className="text-term-text-foot">Unknown</span>
          )
        }
      />

      {origins.length > 0 && (
        <ActionRow
          className="items-start"
          label={origins.length > 1 ? 'Allowed Sites' : 'Site'}
          value={
            <span className="break-all font-mono text-term-caption-1 text-term-text-body">
              {origins.join(', ')}
            </span>
          }
        />
      )}

      {action.user && (
        <ActionRow
          label="Address"
          value={<AddressChip address={action.user} />}
        />
      )}

      {action.desc && (
        <ActionRow
          className="items-start"
          label="Description"
          value={
            <span className="break-words whitespace-pre-wrap text-term-text-body">
              {action.desc}
            </span>
          }
        />
      )}

      <ChainRow chainId={chainId} />
    </ActionCard>
  );
};

const CommonTextActionCard: React.FC<{
  common: NonNullable<ParsedTextActionData['common']>;
  requireData: ActionRequireData | null;
  message: string;
  chainId: number;
}> = ({ common, requireData, message, chainId }) => {
  const req =
    requireData && typeof requireData === 'object'
      ? (requireData as Partial<ContractRequireData & ContractCallRequireData>)
      : null;

  return (
    <ActionCard title={common.title || 'Sign Text'} rawContent={message}>
      {req?.id && (
        <ActionRow
          label="Interact Contract"
          value={<AddressChip address={req.id} />}
        />
      )}

      {req && (
        <ProtocolSubCard
          protocol={req.protocol}
          interacted={req.hasInteraction}
          bornAt={req.bornAt}
          rank={req.rank}
          isDanger={req.isDanger}
        />
      )}

      {common.desc && (
        <ActionRow
          className="items-start"
          label="Description"
          value={
            <span className="break-words whitespace-pre-wrap text-term-text-body">
              {common.desc}
            </span>
          }
        />
      )}

      {common.is_asset_changed && (
        <ActionRow
          label="Asset Impact"
          value={
            <span className="text-term-orange-default">May affect assets</span>
          }
        />
      )}

      {common.is_involving_privacy && (
        <ActionRow
          label="Privacy"
          value={
            <span className="text-term-orange-default">
              Involves privacy data
            </span>
          }
        />
      )}

      <ChainRow chainId={chainId} />
    </ActionCard>
  );
};

const SignMessageCard: React.FC<{ message: string }> = ({ message }) => {
  const [copied, setCopied] = useState(false);
  const [showRawHex, setShowRawHex] = useState(false);

  const { decoded, isHex } = useMemo(() => decodeHexMessage(message), [
    message,
  ]);
  const hasDecodedPreview = isHex && decoded !== null;
  const displayText = hasDecodedPreview ? decoded : message;

  const handleCopy = () => {
    void navigator.clipboard?.writeText(displayText);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  };

  return (
    <section className="flex flex-col gap-12 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-12 py-12">
      <header className="flex items-center justify-between gap-8 border-b border-solid border-term-line pb-10">
        <div className="flex min-w-0 items-center gap-8">
          <h3 className="truncate text-term-body-16 font-bold text-term-title-1">
            Sign Message
          </h3>
          {hasDecodedPreview && (
            <span className="shrink-0 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-6 py-2 text-term-tag-label font-medium text-term-text-foot">
              UTF-8
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-8">
          {hasDecodedPreview && (
            <button
              type="button"
              onClick={() => setShowRawHex((v) => !v)}
              className="cursor-pointer text-term-caption-1 font-medium text-term-text-foot hover:text-term-title-1"
            >
              {showRawHex ? 'Hide Raw' : 'View Raw ›'}
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="cursor-pointer rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-8 py-4 text-term-caption-1 font-medium text-term-title-1 hover:border-term-brand-default"
          >
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </header>

      <pre
        className={cn(
          'max-h-[260px] overflow-auto rounded-term-element bg-term-card-bg-input p-10 text-term-body-14 font-normal text-term-text-body whitespace-pre-wrap',
          isHex && !hasDecodedPreview ? 'font-mono break-all' : 'break-words'
        )}
      >
        {displayText || '(Empty message)'}
      </pre>

      {hasDecodedPreview && showRawHex && (
        <pre className="max-h-[160px] overflow-auto rounded-term-element bg-term-card-bg-input p-10 font-mono text-term-caption-1 font-normal text-term-text-foot whitespace-pre-wrap break-all">
          {message}
        </pre>
      )}
    </section>
  );
};

export const TextActionCards: React.FC<TextActionCardsProps> = ({
  data,
  requireData,
  message,
  chainId,
}) => {
  return (
    <div className="flex flex-col gap-12">
      {data?.verifyAddress && (
        <ProtocolSiteActionCard
          title="Verify Address"
          action={data.verifyAddress}
          message={message}
          chainId={chainId}
        />
      )}

      {data?.createKey && (
        <ProtocolSiteActionCard
          title="Create Key"
          action={data.createKey}
          message={message}
          chainId={chainId}
        />
      )}

      {data?.common && (
        <CommonTextActionCard
          common={data.common}
          requireData={requireData}
          message={message}
          chainId={chainId}
        />
      )}

      <SignMessageCard message={message} />
    </div>
  );
};
