import { createContext } from 'react';

/**
 * Whether an error or a notice may lead to the conversation from here. A
 * dialog has to close for that, since it keeps the rest of the page out of
 * reach, and closing some of them decides something: it rejects a signature.
 * So TerminalDialog turns this off for all it holds.
 */
export const AskingContext = createContext(true);
