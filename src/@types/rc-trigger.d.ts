// antd's own copy, the one patches/@rc-component+trigger+3.10.1.patch changes.
// A version declared here could be installed apart from antd's.
// eslint-disable-next-line import-js/no-extraneous-dependencies
import '@rc-component/trigger';

declare module '@rc-component/trigger/es/interface' {
  interface AlignType {
    /**
     * [top, right, bottom, left], added to the window region the popup must
     * stay inside: `[20, -20, -20, 20]` keeps it 20px clear of every edge.
     * Added by patches/@rc-component+trigger+3.10.1.patch.
     */
    viewportOffset?: [number, number, number, number];
  }
}
