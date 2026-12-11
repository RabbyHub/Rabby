import { useCallback, useEffect, useState } from 'react';
import { HaloGateway } from '@arx-research/libhalo/api/web';
import type { BurnerCommand, BurnerTransport } from '@/utils/burner/burnerCard';
import { BurnerCardError, BurnerPinGuard } from '@/utils/burner/burnerCard';
import { blockCommandResend } from './blockCommandResend';

/** Arx's public HaLo Gateway: the phone becomes the NFC reader. */
export const BURNER_GATEWAY_URL = 'wss://s1.halo-gateway.arx.org';

export type BurnerGatewayStatus =
  | 'pairing'
  | 'waiting-phone'
  | 'connected'
  | 'closed';

/**
 * One gateway session (one QR code) in this page. It lives in the page that
 * shows it, so the PIN typed here never leaves the page except inside the
 * end-to-end encrypted command to the phone.
 */
export class BurnerGatewaySession implements BurnerTransport {
  status: BurnerGatewayStatus = 'pairing';
  qrCode?: string;
  execURL?: string;
  error?: string;
  /**
   * Bumped whenever the phone drops off. Whatever card was read before may
   * not be the one tapped next, so pages read it again.
   */
  phoneEpoch = 0;

  private gateway: HaloGateway;
  private commandsOut = 0;
  private listeners = new Set<() => void>();

  constructor() {
    this.gateway = new HaloGateway(BURNER_GATEWAY_URL, {});
    blockCommandResend((this.gateway as any).ws, () => this.close());
    this.gateway.onDisconnected().subscribe(() => this.update('closed'));
    (this.gateway as any).ws.onUnpackedMessage.addListener((data: any) => {
      if (this.status === 'closed') return;
      if (data?.type === 'executor_disconnected') {
        this.phoneEpoch++;
        this.update('waiting-phone');
      } else if (
        data?.type === 'executor_connected' &&
        this.status === 'waiting-phone' &&
        this.qrCode
      ) {
        this.update('connected');
      }
    });
  }

  async start() {
    try {
      const { qrCode, execURL } = await this.gateway.startPairing();
      this.qrCode = qrCode;
      this.execURL = execURL;
      this.update('waiting-phone');
      await this.gateway.waitConnected();
      this.update('connected');
    } catch (e) {
      this.error = e?.message || String(e);
      this.close();
    }
  }

  exec(command: BurnerCommand) {
    if (this.status !== 'connected') {
      return Promise.reject(
        new BurnerCardError('not-connected', 'The phone is not connected.')
      );
    }
    // libhalo logs whole commands, PIN included, when this flag is set
    try {
      window.localStorage.removeItem('DEBUG_LIBHALO_WEB');
    } catch {
      // no storage, no debug logging either
    }
    this.commandsOut++;
    return this.gateway.execHaloCmd(command as any).finally(() => {
      this.commandsOut--;
    });
  }

  /**
   * Ends the session if a command is still out, so its answer is never used.
   * The phone page is not told: a card tapped afterwards still runs it.
   */
  abort() {
    if (this.commandsOut) this.close();
  }

  close() {
    if (this.status === 'closed') return;
    this.update('closed');
    this.gateway.close().catch(() => undefined);
  }

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private update(status: BurnerGatewayStatus) {
    this.status = status;
    this.listeners.forEach((fn) => fn());
  }
}

let current: BurnerGatewaySession | undefined;

/** Reuses the live session of this page, or opens a new one. */
const getSession = (forceNew = false) => {
  if (forceNew || !current || current.status === 'closed') {
    current?.close();
    current = new BurnerGatewaySession();
    void current.start();
  }
  return current;
};

/** One guard per page: a request id never carries two PIN commands. */
export const burnerPinGuard = new BurnerPinGuard();

const checkKey = (address: string) =>
  `burnerCardCheck:${address.toLowerCase()}`;

/**
 * Whether to read the card (no PIN) before asking for the PIN again. Marked
 * before a PIN goes out and cleared only by a good signature, so a failed or
 * interrupted attempt is remembered after the window closes. Holds no PIN.
 */
export const burnerCardCheck = {
  isNeeded: (address: string) =>
    window.localStorage.getItem(checkKey(address)) !== null,
  require: (address: string) =>
    window.localStorage.setItem(checkKey(address), '1'),
  clear: (address: string) => window.localStorage.removeItem(checkKey(address)),
};

export const useBurnerGateway = () => {
  const [session, setSession] = useState(() => getSession());
  const [, rerender] = useState(0);

  useEffect(() => session.subscribe(() => rerender((n) => n + 1)), [session]);

  const restart = useCallback(() => setSession(getSession(true)), []);

  return { session, status: session.status, restart };
};
