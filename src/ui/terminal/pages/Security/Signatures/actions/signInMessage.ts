export interface SignInMessage {
  domain: string;
  address: string;
  statement?: string;
  uri: string;
  version: string;
  chainId: string;
  nonce: string;
  issuedAt: string;
  expirationTime?: string;
  notBefore?: string;
  requestId?: string;
  resources: string[];
}

const FORMAT = new RegExp(
  [
    '^(?:[a-zA-Z][a-zA-Z0-9+.-]*://)?(\\S+) wants you to sign in with your Ethereum account:\\n',
    '(0x[0-9a-fA-F]{40})\\n\\n',
    // The standard leaves a second empty line where there is no statement.
    // Some libraries leave one.
    '(?:([^\\n]+)\\n\\n|\\n)?',
    'URI: ([^\\n]+)\\n',
    'Version: ([^\\n]+)\\n',
    'Chain ID: (\\d+)\\n',
    'Nonce: ([^\\n]+)\\n',
    'Issued At: ([^\\n]+)',
    '(?:\\nExpiration Time: ([^\\n]+))?',
    '(?:\\nNot Before: ([^\\n]+))?',
    '(?:\\nRequest ID: ([^\\n]*))?',
    '(?:\\nResources:((?:\\n- [^\\n]+)*))?',
    '\\n?$',
  ].join('')
);

/**
 * The fields of a "Sign-In with Ethereum" text (EIP-4361). It is read only
 * when the whole text follows the format: a text with anything more in it is
 * left to be shown as it is, so that no line is hidden behind the fields.
 */
export function parseSignInMessage(text: string): SignInMessage | null {
  const match = FORMAT.exec(text);
  if (!match) return null;
  return {
    domain: match[1],
    address: match[2],
    statement: match[3],
    uri: match[4],
    version: match[5],
    chainId: match[6],
    nonce: match[7],
    issuedAt: match[8],
    expirationTime: match[9],
    notBefore: match[10],
    requestId: match[11],
    resources: (match[12] ?? '')
      .split('\n- ')
      .filter((resource) => resource.length > 0),
  };
}
