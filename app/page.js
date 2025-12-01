"use client";

import { useEffect, useState } from "react";
import { ethers } from "ethers";
import Image from "next/image";

const CONTRACT_ADDRESS = "0x8DeD65E695572184A5d256dB9CE7b9E30e35Dc1c";
const BND_ADDRESS = CONTRACT_ADDRESS;

// Updated BND/AUSD pair
const PAIR_ADDRESS = "0xad9d0f78093e3ceaefc4fb9ba517cd9ae34ed9a4";

const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL || "";

/* ---------------------------
   Minimal Contract ABIs
---------------------------- */
const BND_ABI = [
  "function totalSupply() view returns (uint256)",
  "function maxSupply() view returns (uint256)",
  "function taxHeld() view returns (uint256)",
  "function autoBurnThreshold() view returns (uint256)"
];

const PAIR_ABI = [
  "function getReserves() view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)",
  "function token0() view returns (address)",
  "function token1() view returns (address)"
];

const ERC20_ABI = ["function decimals() view returns (uint8)"];

/* ---------------------------
   Formatting Helper
---------------------------- */
function formatNumber(value) {
  if (value == null || Number.isNaN(value)) return "—";
  return value.toLocaleString(undefined, {
    maximumFractionDigits: 4
  });
}

/* ---------------------------
   Main Component
---------------------------- */
export default function Home() {
  const [onchain, setOnchain] = useState({
    loading: true,
    error: null,
    totalSupply: null,
    burned: null,
    maxSupply: 1_000_000_000,
    burnedPercent: null,
    taxHeld: null,
    threshold: null,
    thresholdProgress: 0
  });

  const [priceData, setPriceData] = useState({
    loading: true,
    error: null,
    price: null,
    liquidityAusd: null,
    lastUpdated: null
  });

  /* ---------------------------
     Load Burn / Supply Stats
  ---------------------------- */
  useEffect(() => {
    async function loadOnchain() {
      if (!RPC_URL) {
        setOnchain((prev) => ({
          ...prev,
          loading: false,
          error: "RPC URL not configured (NEXT_PUBLIC_RPC_URL)"
        }));
        return;
      }

      try {
        const provider = new ethers.JsonRpcProvider(RPC_URL, {
          chainId: 143,
          name: "monad"
        });
        const contract = new ethers.Contract(CONTRACT_ADDRESS, BND_ABI, provider);

        const totalSupplyRaw = await contract.totalSupply();
        const totalSupply = Number(ethers.formatUnits(totalSupplyRaw, 18));

        let maxSupply = 1_000_000_000;
        let taxHeld = null;
        let threshold = null;

        try {
          const ms = await contract.maxSupply();
          maxSupply = Number(ethers.formatUnits(ms, 18));
        } catch {}

        try {
          const th = await contract.taxHeld();
          taxHeld = Number(ethers.formatUnits(th, 18));
        } catch {}

        try {
          const t = await contract.autoBurnThreshold();
          threshold = Number(ethers.formatUnits(t, 18));
        } catch {}

        const burned = Math.max(0, maxSupply - totalSupply);
        const burnedPercent = (burned / maxSupply) * 100;

        const thresholdProgress =
          threshold && taxHeld ? Math.min(100, (taxHeld / threshold) * 100) : 0;

        setOnchain({
          loading: false,
          error: null,
          totalSupply,
          burned,
          maxSupply,
          burnedPercent,
          taxHeld,
          threshold,
          thresholdProgress
        });
      } catch (err) {
        console.error("Failed to load on-chain burn stats:", err);
        setOnchain((prev) => ({
          ...prev,
          loading: false,
          error: "Failed to load on-chain burn stats"
        }));
      }
    }

    loadOnchain();
  }, []);

  /* ---------------------------
     Load Price Feed
  ---------------------------- */
  useEffect(() => {
    if (!RPC_URL) {
      setPriceData((prev) => ({
        ...prev,
        loading: false,
        error: "RPC URL not configured (NEXT_PUBLIC_RPC_URL)"
      }));
      return;
    }

    let cancelled = false;
    let intervalId;

    async function loadPrice() {
      try {
        const provider = new ethers.JsonRpcProvider(RPC_URL, {
          chainId: 143,
          name: "monad"
        });

        const pair = new ethers.Contract(PAIR_ADDRESS, PAIR_ABI, provider);

        const [token0, token1] = await Promise.all([
          pair.token0(),
          pair.token1()
        ]);

        const t0Contract = new ethers.Contract(token0, ERC20_ABI, provider);
        const t1Contract = new ethers.Contract(token1, ERC20_ABI, provider);

        const [dec0Raw, dec1Raw] = await Promise.all([
          t0Contract.decimals(),
          t1Contract.decimals()
        ]);

        const dec0 = Number(dec0Raw);
        const dec1 = Number(dec1Raw);

        const { reserve0, reserve1 } = await pair.getReserves();

        const bnd = BND_ADDRESS.toLowerCase();
        let reserveBnd, reserveAusd;

        if (token0.toLowerCase() === bnd) {
          reserveBnd = Number(ethers.formatUnits(reserve0, dec0));
          reserveAusd = Number(ethers.formatUnits(reserve1, dec1));
        } else if (token1.toLowerCase() === bnd) {
          reserveBnd = Number(ethers.formatUnits(reserve1, dec1));
          reserveAusd = Number(ethers.formatUnits(reserve0, dec0));
        } else {
          throw new Error("BND not found in pair");
        }

        if (reserveBnd <= 0 || reserveAusd <= 0) {
          throw new Error("Zero reserves");
        }

        const price = reserveAusd / reserveBnd;
        const liquidityAusd = reserveAusd * 2;

        if (!cancelled) {
          setPriceData({
            loading: false,
            error: null,
            price,
            liquidityAusd,
            lastUpdated: new Date()
          });
        }
      } catch (err) {
        console.error("Failed to load price:", err);

        if (!cancelled) {
          setPriceData((prev) => ({
            ...prev,
            loading: false,
            error: "Failed to load price from BND/AUSD pair"
          }));
        }
      }
    }

    loadPrice();
    intervalId = setInterval(loadPrice, 20000);

    return () => {
      cancelled = true;
      if (intervalId) clearInterval(intervalId);
    };
  }, []);

  /* ---------------------------
     Price Display
  ---------------------------- */
  const priceDisplay =
    priceData.price != null && !Number.isNaN(priceData.price)
      ? `$${priceData.price.toLocaleString(undefined, {
          minimumFractionDigits: 4,
          maximumFractionDigits: 18
        })}`
      : priceData.loading
      ? "Loading..."
      : "—";

  const showThresholdProgress =
    !onchain.loading &&
    !onchain.error &&
    onchain.threshold &&
    onchain.taxHeld != null;

  /* ---------------------------
     JSX
  ---------------------------- */
  return (
    <div className="page">
      <header className="header">
        <div className="brand">
          <Image
            src="/bnd-logo.png"
            alt="Burn It Down"
            width={40}
            height={40}
            className="brand-logo"
          />
          <div>
            <h1 className="title">Burn It Down</h1>
            <p className="subtitle">Hyper-deflationary burn token on Monad</p>
          </div>
        </div>
      </header>

      <main className="main">
        {/* Token Overview */}
        <section className="section">
          <h2 className="section-title">Token Overview</h2>
          <div className="card-grid">
            <div className="card">
              <p className="label">Name</p>
              <p className="value">Burn It Down</p>
            </div>
            <div className="card">
              <p className="label">Symbol</p>
              <p className="value">BND</p>
            </div>
            <div className="card">
              <p className="label">Network</p>
              <p className="value">Monad</p>
            </div>
          </div>
        </section>

        {/* Contract Address */}
        <section className="section">
          <h2 className="section-title">Contract Address</h2>
          <div className="card">
            <p className="label">BND Contract</p>
            <code className="address">{CONTRACT_ADDRESS}</code>
            <p className="hint">Always double-check this address.</p>
          </div>
        </section>

        {/* Supply */}
        <section className="section">
          <h2 className="section-title">Supply & Burn</h2>

          <div className="card-grid">
            <div className="card">
              <p className="label">Max Supply</p>
              <p className="value">
                {formatNumber(onchain.maxSupply)} <span className="unit">BND</span>
              </p>
              <p className="note">
                Fixed at deployment (fallback if on-chain getter unavailable)
              </p>
            </div>

            <div className="card">
              <p className="label">Current Supply</p>
              <p className="value">
                {onchain.loading
                  ? "Loading..."
                  : formatNumber(onchain.totalSupply)}{" "}
                <span className="unit">BND</span>
              </p>
              <p className="note">Live from totalSupply().</p>
            </div>

            <div className="card">
              <p className="label">Amount Burned</p>
              <p className="value">
                {onchain.loading
                  ? "Loading..."
                  : formatNumber(onchain.burned)}{" "}
                <span className="unit">BND</span>
              </p>
              <p className="note">
                {onchain.burnedPercent
                  ? `${onchain.burnedPercent.toFixed(2)}% burned`
                  : ""}
              </p>
            </div>
          </div>

          {showThresholdProgress && (
            <div className="card threshold-card">
              <p className="label">Auto-Burn Progress</p>
              <p className="note">
                {formatNumber(onchain.taxHeld)} /{" "}
                {formatNumber(onchain.threshold)} BND
              </p>
              <div className="progress">
                <div
                  className="progress-bar"
                  style={{ width: `${onchain.thresholdProgress.toFixed(1)}%` }}
                />
              </div>
              <p className="note-small">
                {onchain.thresholdProgress.toFixed(1)}% of threshold reached.
              </p>
            </div>
          )}

          {onchain.error && (
            <p className="error-text">On-chain data: {onchain.error}</p>
          )}
        </section>

        {/* Price Feed */}
        <section className="section">
          <h2 className="section-title">Price Feed (BND / AUSD)</h2>
          <div className="card">
            <div className="price-header">
              <p className="label">Current Price</p>
              <span className="live-pill">LIVE</span>
            </div>

            <p className="value">{priceDisplay}</p>

            {priceData.liquidityAusd != null && !priceData.error && (
              <p className="note">
                Approx. pool liquidity:{" "}
                {priceData.liquidityAusd.toLocaleString(undefined, {
                  maximumFractionDigits: 8
                })}{" "}
                AUSD
              </p>
            )}

            {priceData.lastUpdated && !priceData.error && (
              <p className="note note-small">
                Last update:{" "}
                {priceData.lastUpdated.toLocaleTimeString()}
              </p>
            )}

            {priceData.error && (
              <p className="error-text">Price feed: {priceData.error}</p>
            )}

            <p className="note">
              Price comes directly from the on-chain BND/AUSD pool.
            </p>
          </div>
        </section>

        {/* Tokenomics */}
        <section className="section">
          <h2 className="section-title">Tokenomics</h2>
          <div className="card">
            <p className="paragraph">
              <strong>Burn It Down (BND)</strong> is a hyper-deflationary token
              on the Monad blockchain…
            </p>

            <ul className="bullet-list">
              <li>
                <strong>Initial Supply:</strong> 1,000,000,000 BND
              </li>
              <li>
                <strong>Trade Tax:</strong> 1% on buys and sells
              </li>
              <li>
                <strong>Auto-Burn Threshold:</strong> 20,000 BND
              </li>
              <li>
                <strong>True Burn:</strong> Burning reduces totalSupply()
              </li>
            </ul>
          </div>
        </section>
      </main>

      <footer className="footer">
        <p>© {new Date().getFullYear()} Burn It Down (BND)</p>
      </footer>
    </div>
  );
}
