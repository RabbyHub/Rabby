import React from 'react';
import { ReactComponent as RcIconArrowRight } from 'ui/assets/dashboard/settings/icon-right-arrow.svg';
import { ReactComponent as RcIconInfoCC } from 'ui/assets/info-cc.svg';
import ThemeIcon from '@/ui/component/ThemeMode/ThemeIcon';
import { TooltipV6 } from '@/ui/component/Tooltip/TooltipV6';

export const SettingArrowIcon = () => (
  <ThemeIcon src={RcIconArrowRight} className="icon icon-arrow-right" />
);

/** Current value shown in grey before the arrow, e.g. language or currency. */
export const SettingValueWithArrow = ({
  value,
  asButton = true,
}: {
  value: React.ReactNode;
  /** Adds `role="button"` to the value span. */
  asButton?: boolean;
}) => (
  <>
    <span
      className="text-14 mr-[8px] text-r-neutral-foot"
      role={asButton ? 'button' : undefined}
    >
      {value}
    </span>
    <SettingArrowIcon />
  </>
);

/**
 * Setting title followed by an ⓘ tooltip icon. The icon is kept on the same
 * line as the last word (or last character for text without spaces, e.g.
 * CJK), so a title that wraps neither pushes the icon to the right edge nor
 * leaves it alone on a new line.
 */
export const TitleWithInfoTooltip = ({
  title,
  tooltip,
}: {
  title: string;
  tooltip: React.ReactNode;
}) => {
  const text = title.trimEnd();
  const lastSpace = text.lastIndexOf(' ');
  const chars = Array.from(text);
  const head =
    lastSpace >= 0 ? text.slice(0, lastSpace + 1) : chars.slice(0, -1).join('');
  const tail =
    lastSpace >= 0 ? text.slice(lastSpace + 1) : chars.slice(-1).join('');

  return (
    <span>
      {head}
      <span className="whitespace-nowrap">
        {tail}
        <TooltipV6 overlayClassName="rectangle" title={tooltip}>
          <RcIconInfoCC className="inline-block align-middle ml-[4px] w-[14px] h-[14px] text-r-neutral-foot hover:text-r-blue-default" />
        </TooltipV6>
      </span>
    </span>
  );
};
