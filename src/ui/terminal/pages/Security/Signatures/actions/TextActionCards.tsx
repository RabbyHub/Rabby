import React, { useMemo, useState } from 'react';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';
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
import { DETAILS_KEY } from './labels';
import { parseSignInMessage } from './signInMessage';
import type { SignInMessage } from './signInMessage';

export interface TextActionCardsProps {
  data: ParsedTextActionData | null;
  requireData: ActionRequireData | null;
  message: string;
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
}> = ({ title, action, message }) => {
  const { t } = useTranslation();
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
            <span className="text-term-text-foot">
              {t('page.activities.signedTx.common.unknown')}
            </span>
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
    </ActionCard>
  );
};

const CommonTextActionCard: React.FC<{
  common: NonNullable<ParsedTextActionData['common']>;
  requireData: ActionRequireData | null;
  message: string;
}> = ({ common, requireData, message }) => {
  const { t } = useTranslation();
  const req =
    requireData && typeof requireData === 'object'
      ? (requireData as Partial<ContractRequireData & ContractCallRequireData>)
      : null;

  return (
    <ActionCard
      title={common.title || t('page.signText.title')}
      rawContent={message}
    >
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
        <p className="m-0 text-term-caption-2 text-term-orange-default">
          {t('page.signTx.common.descTipWarningAssets')}
        </p>
      )}

      {common.is_involving_privacy && (
        <p className="m-0 text-term-caption-2 text-term-orange-default">
          {t('page.signTx.common.descTipWarningPrivacy')}
        </p>
      )}
    </ActionCard>
  );
};

const SignInTime: React.FC<{ value: string }> = ({ value }) => {
  const time = dayjs(value);
  return (
    <span title={value}>
      {time.isValid() ? time.format('YYYY-MM-DD HH:mm:ss') : value}
    </span>
  );
};

/** A "Sign-In with Ethereum" text, field by field. */
const SignInCard: React.FC<{ fields: SignInMessage; text: string }> = ({
  fields,
  text,
}) => {
  const { t } = useTranslation();
  const plain = (value: string) => <span className="break-all">{value}</span>;
  return (
    <ActionCard title={t(`${DETAILS_KEY}.signIn`)} rawContent={text}>
      <ActionRow label="Site" value={plain(fields.domain)} />
      <ActionRow
        label="Address"
        value={<AddressChip address={fields.address} />}
      />
      {fields.statement && (
        <div className="flex flex-col gap-4 text-term-body-14">
          <span className="text-term-text-foot">
            {t(`${DETAILS_KEY}.statement`)}
          </span>
          <p className="m-0 break-words text-term-title-1">
            {fields.statement}
          </p>
        </div>
      )}
      <ChainRow chainId={fields.chainId} />
      <ActionRow label="URI" value={plain(fields.uri)} />
      <ActionRow label="Version" value={plain(fields.version)} />
      <ActionRow label="Nonce" value={plain(fields.nonce)} />
      <ActionRow
        label="Issued at"
        value={<SignInTime value={fields.issuedAt} />}
      />
      {fields.expirationTime && (
        <ActionRow
          label="Expires at"
          value={<SignInTime value={fields.expirationTime} />}
        />
      )}
      {fields.notBefore && (
        <ActionRow
          label="Valid from"
          value={<SignInTime value={fields.notBefore} />}
        />
      )}
      {fields.requestId && (
        <ActionRow label="Request ID" value={plain(fields.requestId)} />
      )}
      {fields.resources.length > 0 && (
        <ActionRow
          className="items-start"
          label="Resources"
          value={fields.resources.map((resource, index) => (
            <div key={index} className="break-all">
              {resource}
            </div>
          ))}
        />
      )}
    </ActionCard>
  );
};

const SignMessageCard: React.FC<{ message: string }> = ({ message }) => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const [showRawHex, setShowRawHex] = useState(false);

  const { decoded, isHex } = useMemo(() => decodeHexMessage(message), [
    message,
  ]);
  const hasDecodedPreview = isHex && decoded !== null;
  const displayText = decoded ?? message;
  const signIn = useMemo(() => parseSignInMessage(displayText), [displayText]);

  const handleCopy = () => {
    void navigator.clipboard?.writeText(displayText);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  };

  if (signIn) return <SignInCard fields={signIn} text={displayText} />;

  return (
    <section className="flex flex-col gap-12 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-12 py-12">
      <header className="flex items-center justify-between gap-8 border-b border-solid border-term-line pb-10">
        <div className="flex min-w-0 items-center gap-8">
          <h3 className="truncate text-term-body-16 font-bold text-term-title-1">
            {t(`${DETAILS_KEY}.signMessage`)}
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
              {showRawHex
                ? t(`${DETAILS_KEY}.hideRaw`)
                : `${t('page.signTx.viewRaw')} ›`}
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="cursor-pointer rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-8 py-4 text-term-caption-1 font-medium text-term-title-1 hover:border-term-brand-default"
          >
            {copied ? t('global.copied') : t(`${DETAILS_KEY}.copy`)}
          </button>
        </div>
      </header>

      <pre
        className={cn(
          'max-h-[260px] overflow-auto rounded-term-element bg-term-card-bg-input p-10 text-term-body-14 font-normal text-term-text-body whitespace-pre-wrap',
          isHex && !hasDecodedPreview ? 'font-mono break-all' : 'break-words'
        )}
      >
        {displayText || t(`${DETAILS_KEY}.emptyMessage`)}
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
}) => {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-12">
      {data?.verifyAddress && (
        <ProtocolSiteActionCard
          title={t('page.signTypedData.verifyAddress.title')}
          action={data.verifyAddress}
          message={message}
        />
      )}

      {data?.createKey && (
        <ProtocolSiteActionCard
          title={t('page.signTypedData.createKey.title')}
          action={data.createKey}
          message={message}
        />
      )}

      {data?.common && (
        <CommonTextActionCard
          common={data.common}
          requireData={requireData}
          message={message}
        />
      )}

      <SignMessageCard message={message} />
    </div>
  );
};
