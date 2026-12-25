import React, { useState } from 'react';
import { ZodError } from 'zod';
import type { TerminalAllowlistConfig } from '@/background/service/terminalSigning/allowlist';
import {
  addBlockedSpender,
  addContractRule,
  removeBlockedSpender,
  removeContractRule,
  resetTerminalAllowlist,
} from '@/background/service/terminalSigning/allowlistStore';
import type { TerminalSigningKind } from '@/background/service/terminalSigning/registry';
import { TerminalDialog } from '@/ui/terminal/components/TerminalDialog';
import { cn } from '@/ui/utils/cn';

interface AllowlistDrawerProps {
  open: boolean;
  onClose: () => void;
  config: TerminalAllowlistConfig;
  busy?: boolean;
  onSave: (next: TerminalAllowlistConfig) => Promise<void>;
}

// Only these kinds supply a spender or contract address to the policy lookup.
const contractKinds: readonly TerminalSigningKind[] = [
  'eth_sendTransaction',
  'erc20_approve',
  'eth_signTypedData_v3',
  'eth_signTypedData_v4',
  'perps_withdraw',
];
const card =
  'flex flex-col gap-12 rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large p-16';
const addPanel =
  'rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large p-12';
const field = 'flex min-w-0 flex-col gap-6 text-term-caption-2 font-medium';
const input =
  'h-[40px] w-full rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input px-8 py-6 text-term-body-14 font-normal text-term-text-body placeholder:text-term-text-foot focus:border-term-brand-default';
const primary =
  'h-[40px] self-end rounded-term-element bg-term-brand-default px-16 font-bold text-term-title-1 hover:bg-term-brand-4 disabled:cursor-not-allowed disabled:bg-term-brand-disable disabled:text-term-title-1/40';
const remove =
  'shrink-0 rounded-term-element px-8 py-6 font-medium text-term-red-default hover:bg-term-red-bg-1 disabled:text-term-red-disable';
const row =
  'flex items-center justify-between gap-12 border-b border-solid border-term-line pb-12';

export function AllowlistDrawer({ open, ...props }: AllowlistDrawerProps) {
  return open ? <AllowlistEditor {...props} /> : null;
}

function AllowlistEditor({
  config,
  busy,
  onClose,
  onSave,
}: Omit<AllowlistDrawerProps, 'open'>) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [resetVersion, setResetVersion] = useState<number>();
  const disabled = busy || saving;
  const contracts = Object.entries(
    config.contractsByChain
  ).flatMap(([chain, rules]) =>
    Object.entries(rules).map(([address, rule]) => ({ chain, address, rule }))
  );

  async function save(
    edit: () => TerminalAllowlistConfig,
    form?: HTMLFormElement
  ) {
    if (disabled) return;
    setError('');
    setResetVersion(undefined);
    let next: TerminalAllowlistConfig;
    try {
      next = edit();
    } catch (err) {
      setError(err instanceof ZodError ? err.issues[0].message : err.message);
      return;
    }
    setSaving(true);
    try {
      await onSave(next);
      form?.reset();
    } catch {
      setError(
        'Could not save the allowlist. Check the current policy and try again.'
      );
    } finally {
      setSaving(false);
    }
  }

  function submitRule(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const chain = String(data.get('chain')).trim();
    const kinds = data.getAll('kind');
    if (!/^[1-9]\d*$/.test(chain) || !Number.isSafeInteger(Number(chain))) {
      setError('Enter a positive whole number for the chain ID.');
      return;
    }
    save(
      () =>
        addContractRule(
          config,
          Number(chain),
          String(data.get('address')).trim(),
          {
            label: String(data.get('label')),
            allowedKinds: contractKinds.filter((kind) => kinds.includes(kind)),
            allowFastSign: data.get('fast') === 'yes',
          }
        ),
      form
    );
  }

  function submitSpender(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const address = String(new FormData(form).get('spender')).trim();
    save(() => addBlockedSpender(config, address), form);
  }

  return (
    <TerminalDialog
      title="Signing allowlist"
      onClose={onClose}
      className="w-[660px] bg-term-bg-1"
    >
      <div
        className="flex min-h-0 flex-col bg-term-bg-1 font-term text-term-body-14 font-normal text-term-text-body"
        aria-busy={disabled}
      >
        <div className="flex items-center justify-between gap-8 border-b border-solid border-term-line px-20 py-12">
          <span aria-live="polite" className="font-medium">
            Policy version {config.policyVersion}
            {disabled && ' · Saving…'}
          </span>
          <button
            type="button"
            className={remove}
            disabled={disabled}
            onClick={() => setResetVersion(config.policyVersion)}
          >
            Reset to defaults
          </button>
        </div>
        {resetVersion === config.policyVersion && (
          <div className="flex items-center gap-12 border-b border-solid border-term-line px-20 py-12">
            <span className="flex-1">
              Replace all contract rules and blocked spenders with the defaults?
            </span>
            <button
              type="button"
              disabled={disabled}
              onClick={() => setResetVersion(undefined)}
            >
              Cancel
            </button>
            <button
              type="button"
              className={remove}
              disabled={disabled}
              onClick={() => save(() => resetTerminalAllowlist(config))}
            >
              Confirm reset
            </button>
          </div>
        )}
        {error && (
          <p
            role="alert"
            className="bg-term-red-bg-1 px-20 py-12 text-term-red-default"
          >
            {error}
          </p>
        )}
        <fieldset
          disabled={disabled}
          className="flex min-h-0 min-w-0 flex-col gap-12 overflow-y-auto p-20"
          onChange={() => setError('')}
        >
          <section className={card}>
            <h3 className="text-term-body-16 font-bold text-term-title-1">
              Contract rules ({contracts.length})
            </h3>
            {contracts.length === 0 && <p>No contract rules.</p>}
            {contracts.map(({ chain, address, rule }) => (
              <div key={chain + address} className={row}>
                <div className="flex min-w-0 flex-col gap-4">
                  <p className="break-all font-medium text-term-title-1">
                    {rule.label} · Chain {chain}
                  </p>
                  <p className="break-all">{address}</p>
                  <p className="break-words text-term-caption-2">
                    {rule.allowedKinds.join(', ')} · Fast sign{' '}
                    {rule.allowFastSign ? 'on' : 'off'}
                  </p>
                </div>
                <button
                  type="button"
                  className={remove}
                  aria-label={`Remove ${address} on chain ${chain}`}
                  onClick={() =>
                    save(() =>
                      removeContractRule(config, Number(chain), address)
                    )
                  }
                >
                  Remove
                </button>
              </div>
            ))}
            <details className={addPanel}>
              <summary className="cursor-pointer font-medium text-term-title-1">
                Add contract rule
              </summary>
              <form
                className="mt-12 flex flex-col gap-12"
                onSubmit={submitRule}
              >
                <div className="grid grid-cols-3 gap-12">
                  <label className={field}>
                    Chain ID
                    <input
                      name="chain"
                      className={input}
                      inputMode="numeric"
                      placeholder="1"
                      required
                    />
                  </label>
                  <label className={cn(field, 'col-span-2')}>
                    Label
                    <input
                      name="label"
                      className={input}
                      maxLength={128}
                      placeholder="Contract name"
                      required
                    />
                  </label>
                </div>
                <label className={field}>
                  Contract or spender address
                  <input
                    name="address"
                    className={input}
                    placeholder="0x…"
                    required
                  />
                </label>
                <fieldset>
                  <legend className="mb-8 text-term-caption-2 font-medium">
                    Allowed signing kinds
                  </legend>
                  <div className="grid grid-cols-2 gap-8 sm:grid-cols-1">
                    {contractKinds.map((kind) => (
                      <label key={kind} className="flex items-center gap-8">
                        <input
                          type="checkbox"
                          name="kind"
                          value={kind}
                          className="accent-term-brand-default [color-scheme:dark]"
                        />
                        {kind}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <label className={field}>
                  Fast sign
                  <select
                    name="fast"
                    className={cn(input, '[color-scheme:dark]')}
                  >
                    <option
                      className="bg-term-bg-1 text-term-text-body"
                      value="no"
                    >
                      Off · Require review
                    </option>
                    <option
                      className="bg-term-bg-1 text-term-text-body"
                      value="yes"
                    >
                      On · Eligible requests only
                    </option>
                  </select>
                </label>
                <button type="submit" className={primary}>
                  Add rule
                </button>
              </form>
            </details>
          </section>
          <section className={card}>
            <h3 className="text-term-body-16 font-bold text-term-title-1">
              Blocked spenders ({config.blockedAddresses.length})
            </h3>
            <p className="text-term-caption-2">
              Blocks matching targets on every chain, even when a contract rule
              matches.
            </p>
            {config.blockedAddresses.map((address) => (
              <div key={address} className={row}>
                <span className="break-all">{address}</span>
                <button
                  type="button"
                  className={remove}
                  aria-label={`Unblock ${address}`}
                  onClick={() =>
                    save(() => removeBlockedSpender(config, address))
                  }
                >
                  Remove
                </button>
              </div>
            ))}
            <form
              className="flex items-end gap-8 sm:flex-col sm:items-stretch"
              onSubmit={submitSpender}
            >
              <label className={cn(field, 'flex-1')}>
                Spender address
                <input
                  name="spender"
                  className={input}
                  placeholder="0x…"
                  required
                />
              </label>
              <button type="submit" className={primary}>
                Block spender
              </button>
            </form>
          </section>
        </fieldset>
      </div>
    </TerminalDialog>
  );
}
