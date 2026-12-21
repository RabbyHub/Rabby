import { ComplexProtocol } from '@rabby-wallet/rabby-api/dist/types';
import { db } from '..';
import { DefiProtocolRow } from '../schema/defi';

class DefiDbService {
  private normalizeAddress(address: string) {
    return address.toLowerCase();
  }

  private buildId(
    address: string,
    protocol: Pick<ComplexProtocol, 'chain' | 'id'>
  ) {
    return `${this.normalizeAddress(address)}-${
      protocol.chain
    }-${protocol.id.toLowerCase()}`;
  }

  private fillRows(address: string, protocols: ComplexProtocol[]) {
    const updatedAt = Date.now();

    return protocols.map<DefiProtocolRow>((protocol) => ({
      ...protocol,
      owner_addr: this.normalizeAddress(address),
      _id: this.buildId(address, protocol),
      _updated_at: updatedAt,
    }));
  }

  async queryProtocols(
    address: string,
    chain?: string
  ): Promise<ComplexProtocol[]> {
    const normalizedAddress = this.normalizeAddress(address);

    if (chain) {
      return db.defi
        .where('[owner_addr+chain]')
        .equals([normalizedAddress, chain])
        .toArray();
    }

    return db.defi.where('owner_addr').equals(normalizedAddress).toArray();
  }

  async replaceAddressProtocols(address: string, protocols: ComplexProtocol[]) {
    const normalizedAddress = this.normalizeAddress(address);
    const rows = this.fillRows(address, protocols);

    await db.transaction('rw', db.defi, async () => {
      await db.defi.where('owner_addr').equals(normalizedAddress).delete();

      if (rows.length) {
        await db.defi.bulkPut(rows);
      }
    });
  }

  async upsertProtocol(address: string, protocol: ComplexProtocol) {
    if (
      !address ||
      !protocol?.id ||
      !protocol?.chain ||
      !Array.isArray(protocol.portfolio_item_list) ||
      !protocol.portfolio_item_list.length
    ) {
      return;
    }

    const normalizedAddress = this.normalizeAddress(address);
    const normalizedProtocolId = protocol.id.toLowerCase();
    const [row] = this.fillRows(address, [protocol]);

    await db.transaction('rw', db.defi, async () => {
      await db.defi
        .where('owner_addr')
        .equals(normalizedAddress)
        .filter((item) => item.id.toLowerCase() === normalizedProtocolId)
        .delete();

      await db.defi.put(row);
    });
  }

  async removeProtocol(address: string, protocolId: string) {
    if (!address || !protocolId) {
      return;
    }

    const normalizedAddress = this.normalizeAddress(address);
    const normalizedProtocolId = protocolId.toLowerCase();

    await db.transaction('rw', db.defi, async () => {
      await db.defi
        .where('owner_addr')
        .equals(normalizedAddress)
        .filter((item) => item.id.toLowerCase() === normalizedProtocolId)
        .delete();
    });
  }

  deleteForAddress(address: string) {
    return db.defi.where('owner_addr').equalsIgnoreCase(address).delete();
  }
}

export const defiDbService = new DefiDbService();
