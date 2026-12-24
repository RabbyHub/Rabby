import React, { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  RcIconExternalCC,
  RcIconGuardCC,
  RcIconSignatureHistoryCC,
} from 'ui/assets/terminal';
import ImgGuardShield from 'ui/assets/terminal/guard-shield.png';
import { cn } from '@/ui/utils/cn';
import {
  WebsiteGuardPolicy,
  WebsiteSignatureRequests,
} from '../Security/Signatures/WebsiteSigningPanels';
import { Dapp, dappHost } from './catalog';
import { DappLogo } from './DappLogo';
import { SiteSwitch } from './SiteSwitch';

/**
 * What the frame may do. Scripts, forms and the site's own origin (its
 * storage, and Rabby's provider, which identifies the site by it) are
 * allowed. Left out: pop-ups (`allow-popups`), navigating this page
 * (`allow-top-navigation*`), dialogs (`allow-modals`) and downloads.
 */
const FRAME_SANDBOX = 'allow-scripts allow-same-origin allow-forms';

type DetailTab = 'site' | 'guard' | 'signatures';
const DETAIL_TABS: DetailTab[] = ['site', 'guard', 'signatures'];

/** The right of the page: the Guard Mode overview, or the open site. */
export const DappViewer = ({
  dapp,
  logos,
}: {
  dapp?: Dapp;
  logos: Map<string, string>;
}) => {
  const { t } = useTranslation();

  return (
    <section
      aria-label={t('page.terminal.dapps.details')}
      className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large"
    >
      {dapp ? (
        // Keyed by site: opening another site starts on its own tab, with a
        // new frame.
        <DappDetails key={dapp.id} dapp={dapp} logos={logos} />
      ) : (
        <GuardModeOverview />
      )}
    </section>
  );
};

const GuardModeOverview = () => {
  const { t } = useTranslation();
  const points = [
    {
      title: t('page.terminal.dapps.overview.domainTitle'),
      body: t('page.terminal.dapps.overview.domainBody'),
    },
    {
      title: t('page.terminal.dapps.overview.restrictionsTitle'),
      body: t('page.terminal.dapps.overview.restrictionsBody'),
    },
  ];

  return (
    <div className="grid flex-1 place-items-center overflow-y-auto p-[clamp(28px,6vw,88px)]">
      <div className="w-full max-w-[440px]">
        <div className="grid h-[52px] w-[52px] place-items-center rounded-term-card border border-solid border-term-line-card-sm bg-term-card-bg-small text-term-brand-default">
          <RcIconGuardCC className="h-28 w-28" />
        </div>
        <h2 className="mt-18 mb-0 text-term-title-24 font-bold text-term-title-1">
          {t('page.terminal.dapps.guardMode')}
        </h2>
        <p className="mt-8 mb-0 text-term-body-14 text-term-text-body">
          {t('page.terminal.dapps.overview.description')}
        </p>
        <dl className="mt-24 mb-0">
          {points.map((point) => (
            <div
              key={point.title}
              className="border-t border-solid border-term-line py-14"
            >
              <dt className="text-term-body-14 font-medium text-term-title-1">
                {point.title}
              </dt>
              <dd className="mt-4 mb-0 text-term-body-14 text-term-text-foot">
                {point.body}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
};

const DappDetails = ({
  dapp,
  logos,
}: {
  dapp: Dapp;
  logos: Map<string, string>;
}) => {
  const { t } = useTranslation();
  const baseId = useId();
  const [tab, setTab] = useState<DetailTab>('site');
  const tabRefs = useRef<Partial<Record<DetailTab, HTMLButtonElement | null>>>(
    {}
  );
  const host = dappHost(dapp);
  const origin = new URL(dapp.embed).origin;
  const tabId = (key: DetailTab) => `${baseId}-tab-${key}`;
  const panelId = (key: DetailTab) => `${baseId}-panel-${key}`;

  const tabLabel = (key: DetailTab) => {
    switch (key) {
      case 'site':
        return host;
      case 'guard':
        return (
          <>
            <RcIconGuardCC className="h-16 w-16 shrink-0" />
            {t('page.terminal.dapps.guardMode')}
          </>
        );
      default:
        return (
          <>
            <RcIconSignatureHistoryCC className="h-16 w-16 shrink-0" />
            {t('page.terminal.dapps.signatures')}
          </>
        );
    }
  };

  // Arrow keys, Home and End move between the tabs and select them.
  const onTabKeyDown = (event: React.KeyboardEvent, index: number) => {
    const last = DETAIL_TABS.length - 1;
    const next = {
      ArrowLeft: index === 0 ? last : index - 1,
      ArrowRight: index === last ? 0 : index + 1,
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const key = DETAIL_TABS[next];
    setTab(key);
    tabRefs.current[key]?.focus();
  };

  const facts = [
    {
      term: t('page.terminal.dapps.facts.origin'),
      value: origin,
    },
    {
      term: t('page.terminal.dapps.facts.isolation'),
      value: t('page.terminal.dapps.facts.isolationValue'),
    },
    {
      term: t('page.terminal.dapps.facts.newWindows'),
      value: t('page.terminal.dapps.facts.blocked'),
    },
    {
      term: t('page.terminal.dapps.facts.redirects'),
      value: t('page.terminal.dapps.facts.blocked'),
    },
    {
      term: t('page.terminal.dapps.facts.category'),
      value: t(`page.terminal.dapps.categories.${dapp.category}`),
    },
    { term: t('page.terminal.dapps.facts.url'), value: dapp.home },
  ];

  return (
    <>
      <div className="flex h-[45px] shrink-0 items-center gap-12 border-b border-solid border-term-line px-16">
        <img src={ImgGuardShield} alt="" className="h-24 w-24 shrink-0" />
        <div
          role="tablist"
          aria-label={t('page.terminal.dapps.details')}
          className="flex min-w-0 flex-1 gap-12 self-stretch overflow-x-auto"
        >
          {DETAIL_TABS.map((key, index) => (
            <button
              key={key}
              ref={(node) => {
                tabRefs.current[key] = node;
              }}
              type="button"
              role="tab"
              id={tabId(key)}
              aria-controls={panelId(key)}
              aria-selected={tab === key}
              tabIndex={tab === key ? 0 : -1}
              onClick={() => setTab(key)}
              onKeyDown={(event) => onTabKeyDown(event, index)}
              className={cn(
                'relative inline-flex shrink-0 items-center gap-4 border-0 bg-transparent px-4 whitespace-nowrap text-term-text-foot after:absolute after:inset-x-4 after:bottom-1 after:h-2 after:rounded-[2px] hover:text-term-text-body focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-term-brand-default aria-selected:text-term-text-body aria-selected:after:bg-term-brand-default',
                key === 'site'
                  ? 'text-term-body-14 font-medium'
                  : 'text-term-caption-1 font-normal'
              )}
            >
              {tabLabel(key)}
            </button>
          ))}
        </div>
        <SiteSwitch dapp={dapp} icon={logos.get(host) ?? ''} />
      </div>

      {/* The panels stay mounted, so going back to the site's tab does not
          reload it. */}
      <div className="relative min-h-0 flex-1">
        <div
          role="tabpanel"
          id={panelId('site')}
          aria-labelledby={tabId('site')}
          hidden={tab !== 'site'}
          className="absolute inset-0 bg-term-bg-1"
        >
          <iframe
            title={t('page.terminal.dapps.frameTitle', { name: dapp.name })}
            src={dapp.embed}
            sandbox={FRAME_SANDBOX}
            referrerPolicy="no-referrer"
            className="block h-full w-full border-0"
          />
        </div>

        <div
          role="tabpanel"
          id={panelId('guard')}
          aria-labelledby={tabId('guard')}
          hidden={tab !== 'guard'}
          tabIndex={0}
          className="absolute inset-0 overflow-y-auto px-[clamp(16px,3vw,32px)] py-24 outline-none"
        >
          <dl className="m-0 max-w-[680px]">
            {facts.map((fact) => (
              <div
                key={fact.term}
                className="grid grid-cols-[minmax(90px,33%)_minmax(0,1fr)] gap-10 border-b border-solid border-term-line py-12 text-term-body-14"
              >
                <dt className="text-term-text-foot">{fact.term}</dt>
                <dd className="m-0 break-words text-term-title-1">
                  {fact.value}
                </dd>
              </div>
            ))}
          </dl>
          {tab === 'guard' && <WebsiteGuardPolicy origin={origin} />}
          <a
            href={dapp.home}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-18 inline-flex items-center gap-6 rounded-term-element border border-solid border-term-line-card-sm px-10 py-6 text-term-caption-1 font-medium text-term-text-body hover:bg-term-card-bg-small hover:text-term-title-1"
          >
            {t('page.terminal.dapps.facts.open')}
            <RcIconExternalCC className="h-14 w-14" />
          </a>
        </div>

        <div
          role="tabpanel"
          id={panelId('signatures')}
          aria-labelledby={tabId('signatures')}
          hidden={tab !== 'signatures'}
          tabIndex={0}
          className="absolute inset-0 overflow-y-auto px-[clamp(16px,3vw,32px)] py-24 outline-none"
        >
          <div className="flex items-center gap-12">
            <DappLogo
              dapp={dapp}
              logos={logos}
              size={32}
              className="rounded-[8px]"
            />
            <div className="min-w-0">
              <h2 className="m-0 truncate text-term-body-16 font-bold text-term-title-1">
                {dapp.name}
              </h2>
              <div className="truncate text-term-caption-1 font-medium text-term-text-foot">
                {host}
              </div>
            </div>
          </div>
          {tab === 'signatures' && <WebsiteSignatureRequests origin={origin} />}
        </div>
      </div>
    </>
  );
};
