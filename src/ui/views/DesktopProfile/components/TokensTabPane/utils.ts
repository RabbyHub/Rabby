export const ScrollToDomById = (id: string, stickAnchor?: boolean) => {
  const dom = document.getElementById(id);
  // const bar = document.getElementById('_anchor');
  if (!dom) return;

  const y = dom.getBoundingClientRect().y;
  const scrollElement = document.querySelector('.js-scroll-element');

  if (!scrollElement) {
    return;
  }

  const scrollY = scrollElement.scrollTop;

  scrollElement?.scrollTo({
    top: scrollY + y - 103 - (stickAnchor ? 60 + 57 : 0), // 103 是stick header的高度
    behavior: 'smooth',
  });
};
