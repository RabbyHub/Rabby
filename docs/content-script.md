# Content-script

this script is intended to inject the `ethereum provider` into dapp's page.

Although `content-script` share the same dom with `dapp`, but the context is different.

`content-script` will inject the `provider` with a inline script element at `document_start`.

`content-script` connects to the page provider through a `WindowPostMessageStream`. The stream uses the fixed names `rabby-content-script` and `rabby-page-provider`; its implementation is in `src/utils/message/broadcastChannelMessage.ts`.

## message pass

### from dapp

when dapp uses a provider function such as `ethereum.request`, the page provider sends a message to `content-script` through the `WindowPostMessageStream`.

### to background

the `content-script` will connect `background` in the start through `runtime.connect()` (`src/utils/message/portMessage.ts`).

after `content-script` receive the message from dapp, it will send the message to background, using the `runtime channel`.

requests are queued by the provider and can be handled concurrently, up to a limit of 1,000 in-flight requests. Requests beyond that limit wait in the queue until an in-flight request completes.

## request queue

the provider queue is not tied to page visibility: requests are queued when the concurrency limit is reached, whether the page is visible or hidden.
