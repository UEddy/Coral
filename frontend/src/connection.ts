// One CIP-30 wallet connection, shared by the guarded wallet panel and the
// "Guard my wallet" screen.

import { useCallback, useEffect, useState } from "react";
import { BrowserWallet, deserializeAddress } from "coral-off-chain";

export type Connected = { wallet: BrowserWallet; name: string; address: string; keyHash: string };

export type Connection = {
  installed: { id: string; name: string }[];
  conn: Connected | null;
  error: string | null;
  connect: (id: string, name: string) => Promise<void>;
};

export function useConnection(): Connection {
  const [installed, setInstalled] = useState<{ id: string; name: string }[]>([]);
  const [conn, setConn] = useState<Connected | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setInstalled(BrowserWallet.getInstalledWallets().map((w) => ({ id: w.id, name: w.name })));
  }, []);

  const connect = useCallback(async (id: string, name: string) => {
    try {
      const wallet = await BrowserWallet.enable(id);
      if ((await wallet.getNetworkId()) !== 0) {
        setError(`${name} is on mainnet. Switch it to preprod to use Coral.`);
        return;
      }
      const address = await wallet.getChangeAddress();
      const keyHash = deserializeAddress(address).pubKeyHash;
      if (!keyHash) {
        setError(`${name}'s address is not a key address. Coral needs a regular wallet account.`);
        return;
      }
      setConn({ wallet, name, address, keyHash });
      setError(null);
    } catch (e) {
      setError(`Could not connect ${name}: ${(e as Error).message}`);
    }
  }, []);

  return { installed, conn, error, connect };
}

export const explorer = (tx: string) => `https://preprod.cardanoscan.io/transaction/${tx}`;
