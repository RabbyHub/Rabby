import React from 'react';
import clsx from 'clsx';
import { ThemeIconType } from '@/constant';

type ThemeIconProps<T extends ThemeIconType> = (T extends string
  ? React.ImgHTMLAttributes<HTMLImageElement>
  : React.SVGProps<SVGSVGElement>) & {
  src: T;
  // darkModeIcon?: React.ReactNode,
  className?: string;
  imgClassName?: string;
  svgClassName?: string;
  svgSize?: number | string;
};

function ThemeIcon<T extends ThemeIconType>(
  {
    src: ImgSrcOrSvg,
    // darkModeIcon,
    className,
    imgClassName,
    svgClassName,
    svgSize,
    ...props
  }: ThemeIconProps<T>,
  ref: React.ForwardedRef<HTMLImageElement & SVGSVGElement>
) {
  if (typeof ImgSrcOrSvg === 'string') {
    return (
      <img
        {...(props as React.ImgHTMLAttributes<HTMLImageElement>)}
        ref={ref}
        src={ImgSrcOrSvg}
        className={clsx(className, imgClassName)}
      />
    );
  }

  if (!ImgSrcOrSvg) {
    if (process.env.NODE_ENV === 'development') {
      console.warn(
        `ThemeIcon: src is ${ImgSrcOrSvg}, see more details from trace stack`
      );
    }
    return null;
  }

  const SvgComponet = ImgSrcOrSvg as React.FC<React.SVGProps<SVGSVGElement>>;

  return (
    <SvgComponet
      {...(props as React.SVGProps<SVGSVGElement>)}
      ref={ref}
      className={clsx(className, svgClassName)}
      {...(svgSize && {
        width: svgSize,
        height: svgSize,
      })}
    />
  );
}

// Tooltip and Popover anchor their popup to this ref.
export default React.forwardRef(ThemeIcon) as <T extends ThemeIconType>(
  props: ThemeIconProps<T> & React.RefAttributes<Element>
) => React.ReactElement | null;
