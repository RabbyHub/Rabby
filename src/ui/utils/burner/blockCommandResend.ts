interface PackedSocket {
  sendPacked(data: any): void;
}

/**
 * libhalo's gateway requestor sends its last command again when the phone
 * reconnects ("repeat last command" in halo/gateway/requestor.ts). That
 * command can carry the PIN, and a second PIN attempt must never happen
 * without a new click. This lets every `request_cmd` packet out once (keyed
 * by its request uid) and calls `onBlocked` instead of a second send, which
 * should close the session so the pending call fails.
 */
export const blockCommandResend = (
  socket: PackedSocket | undefined,
  onBlocked: () => void
) => {
  if (!socket || typeof socket.sendPacked !== 'function') {
    // fail closed if libhalo's internals change
    throw new Error('Unsupported HaLo Gateway client version');
  }
  const sent = new Set<unknown>();
  const sendPacked = socket.sendPacked.bind(socket);
  socket.sendPacked = (data: any) => {
    if (data?.type === 'request_cmd') {
      if (data.uid === undefined || sent.has(data.uid)) {
        onBlocked();
        return;
      }
      sent.add(data.uid);
    }
    sendPacked(data);
  };
};
