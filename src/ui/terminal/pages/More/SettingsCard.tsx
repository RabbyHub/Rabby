import React from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/ui/utils/cn';
import { AskHint } from '../../feedback/AskHint';

export function SettingsCard({
  title,
  action,
  className,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      className={cn(
        'min-w-0 rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large p-24 font-term text-term-body-14 text-term-title-1',
        className
      )}
    >
      <div className="mb-24 flex min-w-0 flex-wrap items-center justify-between gap-12">
        <h1 className="text-term-title-20 font-bold text-term-title-1">
          {title}
        </h1>
        {action}
      </div>
      {children}
    </section>
  );
}

export function SettingsGrid({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'grid grid-cols-3 gap-8 max-[1080px]:grid-cols-2 max-[520px]:grid-cols-1',
        className
      )}
    >
      {children}
    </div>
  );
}

export function SettingsOption({
  selected,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { selected: boolean }) {
  return (
    <button
      {...props}
      type="button"
      aria-pressed={selected}
      className={cn(
        'flex min-h-[52px] items-center gap-10 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input px-16 py-8 text-left text-term-body-14 font-medium break-words transition-colors aria-[pressed=false]:enabled:hover:bg-term-card-bg-small focus-visible:outline-2 focus-visible:outline-term-brand-default aria-pressed:border-term-brand-default aria-pressed:bg-term-brand-2',
        className
      )}
    />
  );
}

export function SettingsRetry({ retry }: { retry: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center">
      <button type="button" onClick={retry} className="text-term-brand-default">
        {t('global.tryAgain')}
      </button>
      <AskHint question="settingsNotLoaded" />
    </div>
  );
}
