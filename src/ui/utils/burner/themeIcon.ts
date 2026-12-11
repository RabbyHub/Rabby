import IconBurner from 'ui/assets/walletlogo/burner.svg';
import IconBurnerDark from 'ui/assets/walletlogo/burner-dark.svg';

// Brand icons are plain URLs rendered as <img> all over the UI, often before
// the theme class is set. Swapping in CSS follows the theme without re-renders.
const sheet = new CSSStyleSheet();
sheet.insertRule(
  `html.dark img[src="${IconBurner}"] { content: url("${IconBurnerDark}"); }`
);
(document as any).adoptedStyleSheets = [
  ...(document as any).adoptedStyleSheets,
  sheet,
];
