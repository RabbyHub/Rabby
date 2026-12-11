import { Tooltip, TooltipRef } from 'antd';
import React from 'react';
import { ReactComponent as IconQuestionMark } from 'ui/assets/sign/question-mark.svg';

/**
 * The help icon next to an action the wallet could not decode.
 * The popup renders inside the action header, where ActionWrapper.module.css
 * styles it and moves it to line up with the card after antd has placed it,
 * so antd's arrow misses the icon; aim it here instead.
 */
export const DecodeTooltip = ({ title }: { title: React.ReactNode }) => {
  const ref = React.useRef<TooltipRef>(null);
  const [arrowLeft, setArrowLeft] = React.useState<number>();

  return (
    <Tooltip
      ref={ref}
      placement="bottom"
      getPopupContainer={(trigger) => trigger.parentElement ?? document.body}
      classNames={{
        root: 'w-[max-content] decode-tooltip',
        container: 'decode-tooltip-container',
        arrow: 'decode-tooltip-arrow',
      }}
      styles={
        arrowLeft === undefined ? undefined : { arrow: { left: arrowLeft } }
      }
      onPopupAlign={(popup) => {
        const icon = ref.current?.nativeElement;
        const container = popup.offsetParent;
        if (!icon || !container) return;
        const iconRect = icon.getBoundingClientRect();
        const popupLeft =
          container.getBoundingClientRect().left +
          container.clientLeft +
          popup.offsetLeft;
        setArrowLeft(iconRect.left + iconRect.width / 2 - popupLeft);
      }}
      title={title}
    >
      <IconQuestionMark className="w-14 text-r-neutral-foot ml-2 mt-2" />
    </Tooltip>
  );
};
