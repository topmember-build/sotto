'use client';

import type { ZamaSDK } from '@zama-fhe/sdk';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  createPublicClient,
  createWalletClient,
  custom,
  http,
  type Address,
  type EIP1193Provider,
  type PublicClient,
  type WalletClient,
} from 'viem';
import { bscTestnet } from 'viem/chains';

import { CHAIN_ID, CHAIN_ID_HEX, RPC_URL } from './chain';
import { errorMessage } from './format';

type EthProvider = EIP1193Provider & {
  on?: (event: string, handler: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, handler: (...args: unknown[]) => void) => void;
};

type WalletContextValue = {
  publicClient: PublicClient;
  account?: Address;
  chainId?: number;
  walletClient?: WalletClient;
  sdk?: ZamaSDK;
  connecting: boolean;
  error?: string;
  hasWallet: boolean;
  onRightChain: boolean;
  connect: () => Promise<void>;
  disconnect: () => void;
  switchToBsc: () => Promise<void>;
  clearError: () => void;
};

const WalletContext = createContext<WalletContextValue | null>(null);

// In the browser, reads go through the app's own /api/rpc passthrough (same-origin, retried,
// no CORS surprises on public nodes). On the server, use the upstream URL directly.
const publicClient = createPublicClient({
  chain: bscTestnet,
  transport: http(typeof window === 'undefined' ? RPC_URL : '/api/rpc', { timeout: 30_000, retryCount: 3 }),
});

function getEth(): EthProvider | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { ethereum?: EthProvider }).ethereum;
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<Address>();
  const [chainId, setChainId] = useState<number>();
  const [walletClient, setWalletClient] = useState<WalletClient>();
  const [sdk, setSdk] = useState<ZamaSDK>();
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string>();
  const [hasWallet, setHasWallet] = useState(false);
  const providerRef = useRef<EthProvider | null>(null);

  const clearError = useCallback(() => setError(undefined), []);

  const build = useCallback(async (eth: EthProvider, accounts: Address[], chainIdHex: string) => {
    const nextAccount = accounts[0];
    const nextChainId = Number(chainIdHex);
    const nextWalletClient = createWalletClient({
      account: nextAccount,
      chain: bscTestnet,
      transport: custom(eth),
    });
    const [{ ZamaSDK }, { web }, { createConfig }, { bscTestnet: bscFhe }] = await Promise.all([
      import('@zama-fhe/sdk'),
      import('@zama-fhe/sdk/web'),
      import('@zama-fhe/sdk/viem'),
      import('@zama-fhe/sdk/chains'),
    ]);
    // The SDK's WASM worker reads chain state via `chain.network`, and verifies the FHE key
    // against KMSGeneration on Sepolia via `chain.keyVerification.chain.network`. Point both at
    // same-origin read-only passthroughs (absolute URLs, because the worker may be a blob worker).
    const origin = window.location.origin;
    const inner = bscFhe.keyVerification?.chain;
    const chain = {
      ...bscFhe,
      network: `${origin}/api/rpc`,
      ...(inner
        ? {
            keyVerification: {
              ...bscFhe.keyVerification,
              chain: { ...inner, network: `${origin}/api/sepolia` },
            },
          }
        : {}),
    };
    const nextSdk = new ZamaSDK(
      createConfig({
        chains: [chain],
        publicClient,
        walletClient: nextWalletClient,
        relayers: { [chain.id]: web() },
      }),
    );
    providerRef.current = eth;
    setAccount(nextAccount);
    setChainId(nextChainId);
    setWalletClient(nextWalletClient);
    setSdk(nextSdk);
  }, []);

  const connect = useCallback(async () => {
    setError(undefined);
    const eth = getEth();
    if (!eth) {
      setError('No EIP-1193 wallet found. Install MetaMask (or another BSC-compatible wallet) and reload.');
      return;
    }
    setConnecting(true);
    try {
      const accounts = (await eth.request({ method: 'eth_requestAccounts' })) as Address[];
      if (!accounts?.length) throw new Error('No account was authorized.');
      const chainIdHex = (await eth.request({ method: 'eth_chainId' })) as string;
      await build(eth, accounts, chainIdHex);
      window.localStorage.setItem('sotto.connected', '1');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setConnecting(false);
    }
  }, [build]);

  const disconnect = useCallback(() => {
    providerRef.current = null;
    setAccount(undefined);
    setChainId(undefined);
    setWalletClient(undefined);
    setSdk(undefined);
    if (typeof window !== 'undefined') window.localStorage.removeItem('sotto.connected');
  }, []);

  const switchToBsc = useCallback(async () => {
    const eth = providerRef.current ?? getEth();
    if (!eth) return;
    setError(undefined);
    const syncChain = async () => {
      try {
        const hex = (await eth.request({ method: 'eth_chainId' })) as string;
        setChainId(Number(hex));
      } catch {
        // the chainChanged event will update it if the wallet supports it
      }
    };
    try {
      await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: CHAIN_ID_HEX }] });
      await syncChain();
    } catch (e) {
      const code = (e as { code?: number }).code;
      if (code === 4902) {
        try {
          await eth.request({
            method: 'wallet_addEthereumChain',
            params: [
              {
                chainId: CHAIN_ID_HEX,
                chainName: 'BNB Smart Chain Testnet',
                nativeCurrency: { name: 'tBNB', symbol: 'tBNB', decimals: 18 },
                rpcUrls: [RPC_URL],
                blockExplorerUrls: ['https://testnet.bscscan.com'],
              },
            ],
          });
          await syncChain();
        } catch (addError) {
          setError(errorMessage(addError));
        }
      } else {
        setError(errorMessage(e));
      }
    }
  }, []);

  // Detect an injected wallet after mount (keeps SSR output stable).
  useEffect(() => {
    setHasWallet(Boolean(getEth()));
  }, []);

  // Silent reconnect on reload if the user connected before.
  useEffect(() => {
    const eth = getEth();
    if (!eth) return;
    let cancelled = false;
    void (async () => {
      if (window.localStorage.getItem('sotto.connected') !== '1') return;
      try {
        const accounts = (await eth.request({ method: 'eth_accounts' })) as Address[];
        if (cancelled || !accounts?.length) return;
        const chainIdHex = (await eth.request({ method: 'eth_chainId' })) as string;
        await build(eth, accounts, chainIdHex);
      } catch {
        // stay disconnected; the user can connect manually
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [build]);

  // Follow account and chain changes only while a wallet is connected. When `account` clears
  // (disconnect), this effect cleans up and no listener stays attached.
  useEffect(() => {
    const eth = getEth();
    if (!eth?.on || !account) return;
    const onAccounts = (next: unknown) => {
      const accounts = next as Address[];
      if (!accounts?.length) {
        disconnect();
        return;
      }
      void (async () => {
        try {
          const chainIdHex = (await eth.request({ method: 'eth_chainId' })) as string;
          await build(eth, accounts, chainIdHex);
        } catch {
          // keep the current state; the user can reconnect manually
        }
      })();
    };
    const onChain = (hex: unknown) => {
      setChainId(Number(hex));
      void build(eth, [account], String(hex));
    };
    eth.on('accountsChanged', onAccounts);
    eth.on('chainChanged', onChain);
    return () => {
      eth.removeListener?.('accountsChanged', onAccounts);
      eth.removeListener?.('chainChanged', onChain);
    };
  }, [account, build, disconnect]);

  const value = useMemo<WalletContextValue>(
    () => ({
      publicClient,
      account,
      chainId,
      walletClient,
      sdk,
      connecting,
      error,
      hasWallet,
      onRightChain: chainId === CHAIN_ID,
      connect,
      disconnect,
      switchToBsc,
      clearError,
    }),
    [account, chainId, walletClient, sdk, connecting, error, hasWallet, connect, disconnect, switchToBsc, clearError],
  );

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet(): WalletContextValue {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error('useWallet must be used inside <WalletProvider>');
  return ctx;
}

/** Unix seconds, ticking once per second on the client. */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = window.setInterval(() => setNow(Math.floor(Date.now() / 1000)), intervalMs);
    return () => window.clearInterval(t);
  }, [intervalMs]);
  return now;
}
