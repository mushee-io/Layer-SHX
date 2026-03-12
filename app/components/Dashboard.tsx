'use client';

import { useMemo, useState } from 'react';
import { getAddress, signTransaction } from '@stellar/freighter-api';
import { Horizon, Networks, Operation, TransactionBuilder, Asset } from '@stellar/stellar-sdk';

type Links = {
  website: string;
  twitter: string;
  promptCost: string;
};

type Message = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
};

const server = new Horizon.Server('https://horizon-testnet.stellar.org');
const nativeAsset = Asset.native();
const LOBSTR_SIGNER_URL = 'https://lobstr.co/signer-extension/';
const RABET_URL = 'https://rabet.io/';

function uid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export default function Dashboard({ onBack, links }: { onBack: () => void; links: Links }) {
  const [mode, setMode] = useState<'chat' | 'image' | 'tasks' | 'vault'>('chat');
  const [connected, setConnected] = useState(false);
  const [walletAddress, setWalletAddress] = useState('');
  const [balance, setBalance] = useState('0.00 XLM');
  const [walletLabel, setWalletLabel] = useState('No wallet connected');
  const [input, setInput] = useState('');
  const [imagePrompt, setImagePrompt] = useState('Create a clean abstract Mushee Cloud hero image in white, black, and blue.');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<Message[]>([
    {
      id: uid(),
      role: 'assistant',
      content: 'Welcome to Mushee Cloud. Connect a Stellar wallet, confirm a testnet XLM payment, and run prompts powered by Gemini.'
    }
  ]);

  const treasury = useMemo(
    () =>
      process.env.NEXT_PUBLIC_TREASURY_STELLAR_ADDRESS ||
      process.env.TREASURY_STELLAR_ADDRESS ||
      'GAQJARPI6MTGTCX6BB7UZLLBQ2DCZCJDI47OHKUEGQBSJCDHTRSQOCY4',
    []
  );

  async function refreshBalance(address: string) {
    const account = await server.loadAccount(address);
    const xlm = account.balances.find((item: any) => item.asset_type === 'native');
    setBalance(`${Number(xlm?.balance || 0).toFixed(2)} XLM`);
  }

  async function connectFreighter() {
    try {
      const addr = await getAddress();
      if (!addr?.address) {
        throw new Error('Freighter did not return an address.');
      }
      setWalletAddress(addr.address);
      setWalletLabel('Freighter');
      setConnected(true);
      await refreshBalance(addr.address);
    } catch (error) {
      console.error(error);
      alert('Freighter could not connect. Open the Freighter extension, allow this site, switch to Stellar testnet, then try again.');
    }
  }

  async function sendPayment() {
    if (!connected || !walletAddress) {
      throw new Error('Connect a Stellar wallet first.');
    }

    if (walletLabel !== 'Freighter') {
      throw new Error('Prompt payments are currently wired to Freighter for signing.');
    }

    const source = await server.loadAccount(walletAddress);
    const tx = new TransactionBuilder(source, {
      fee: '10000',
      networkPassphrase: Networks.TESTNET
    })
      .addOperation(
        Operation.payment({
          destination: treasury,
          asset: nativeAsset,
          amount: Number(links.promptCost).toFixed(2)
        })
      )
      .setTimeout(180)
      .build();

    const signed = await signTransaction(tx.toXDR(), {
      networkPassphrase: Networks.TESTNET,
      address: walletAddress
    });

    if (signed.error || !signed.signedTxXdr) {
      throw new Error(signed.error || 'Transaction signing failed.');
    }

    const result = await fetch('/api/pay', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ signedXdr: signed.signedTxXdr })
    });

    const data = await result.json();
    if (!result.ok) {
      throw new Error(data.error || 'Payment failed.');
    }

    await refreshBalance(walletAddress);
    return data.hash as string;
  }

  async function runPrompt() {
    if (!input.trim()) return;
    const userText = input.trim();
    setMessages((prev) => [...prev, { id: uid(), role: 'user', content: userText }]);
    setInput('');
    setLoading(true);

    try {
      const txHash = await sendPayment();
      const response = await fetch('/api/gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'chat',
          prompt: userText,
          txHash
        })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Gemini request failed.');
      setMessages((prev) => [...prev, { id: uid(), role: 'assistant', content: data.text }]);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Something went wrong.';
      setMessages((prev) => [...prev, { id: uid(), role: 'assistant', content: message }]);
    } finally {
      setLoading(false);
    }
  }

  async function runImagePrompt() {
    setLoading(true);
    try {
      const txHash = await sendPayment();
      const response = await fetch('/api/gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'image',
          prompt: imagePrompt,
          txHash
        })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Image prompt failed.');
      setMessages((prev) => [...prev, { id: uid(), role: 'assistant', content: data.text }]);
      setMode('chat');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Something went wrong.';
      setMessages((prev) => [...prev, { id: uid(), role: 'assistant', content: message }]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="dashboard-root">
      <aside className="sidebar">
        <div className="sidebar-brand sidebar-brand-textonly">
          <div>
            <div className="brand-kicker">MUSHEE</div>
            <div className="brand-title">Cloud Dashboard</div>
            <div className="brand-subtitle">Prompt workspace</div>
          </div>
        </div>

        <button className="secondary-btn full" onClick={onBack}>Back to landing</button>

        <div className="menu-list">
          {[
            ['chat', 'New chat'],
            ['image', 'Generate image'],
            ['tasks', 'Tasks'],
            ['vault', 'Vault']
          ].map(([key, label]) => (
            <button
              key={key}
              className={`menu-item ${mode === key ? 'active' : ''}`}
              onClick={() => setMode(key as any)}
            >
              <span>{label}</span>
              {key === 'vault' ? <small>Locked</small> : null}
            </button>
          ))}
        </div>

        <section className="side-card">
          <h3>Wallet</h3>
          <p>Stellar ecosystem wallet flow</p>
          <div className="wallet-buttons">
            <button className="primary-btn full blue" onClick={connectFreighter}>
              {connected && walletLabel === 'Freighter' ? 'Freighter connected' : 'Connect Freighter'}
            </button>
            <div className="wallet-option-row">
              <a className="secondary-btn wallet-option" href={LOBSTR_SIGNER_URL} target="_blank" rel="noreferrer">
                Use Lobstr Signer
              </a>
              <a className="secondary-btn wallet-option" href={RABET_URL} target="_blank" rel="noreferrer">
                Use Rabet
              </a>
            </div>
          </div>
          <div className="wallet-help">
            Freighter is wired for signing in this build. Lobstr Signer and Rabet are linked here so reviewers can see the Stellar wallet options from the dashboard.
          </div>
          <div className="wallet-info">
            <div><strong>Connected with:</strong> {walletLabel}</div>
            <div><strong>Balance:</strong> {balance}</div>
            <div><strong>Network:</strong> Stellar testnet</div>
            <div><strong>Settlement:</strong> SHX on mainnet</div>
            {walletAddress ? <div className="address-line"><strong>Wallet:</strong> {walletAddress}</div> : null}
          </div>
        </section>

        <section className="side-card soft-blue">
          <h3>Claim faucet</h3>
          <p>Testnet balance tools</p>
          <div className="faucet-copy">Claim testnet XLM to explore the prompt flow.</div>
          <a className="secondary-btn full" href="https://laboratory.stellar.org/#account-creator?network=test" target="_blank" rel="noreferrer">
            Claim testnet XLM
          </a>
        </section>
      </aside>

      <main className="main-panel">
        <div className="dashboard-topbar">
          <div>
            <div className="muted">Mushee Cloud</div>
            <h1>AI workspace with Stellar-powered prompt payments</h1>
          </div>
          <div className="badge-row">
            <span className="soft-badge">UK incorporated</span>
            <span className="soft-badge">XLM testnet live</span>
            <span className="soft-badge">SHX settlement later</span>
          </div>
        </div>

        <div className="dashboard-grid">
          <section className="workspace-card">
            <div className="workspace-head">
              <div>
                <h2>{mode === 'chat' ? 'Chat' : mode === 'image' ? 'Image generation' : mode === 'tasks' ? 'Task runner' : 'Vault'}</h2>
                <p>Generate copy, explore concepts, create visuals, and test the Stellar-powered payment flow in one premium workspace.</p>
              </div>
              <button className="secondary-btn">New</button>
            </div>

            {mode === 'chat' && (
              <>
                <div className="chat-scroll">
                  {messages.map((message) => (
                    <div key={message.id} className={`chat-row ${message.role}`}>
                      <div className={`bubble ${message.role}`}>{message.content}</div>
                    </div>
                  ))}
                  {loading ? (
                    <div className="chat-row assistant">
                      <div className="bubble assistant">Thinking…</div>
                    </div>
                  ) : null}
                </div>
                <div className="composer">
                  <textarea
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder="Ask Mushee Cloud to write, reason, summarize, or generate product-ready content..."
                  />
                  <div className="composer-footer">
                    <span>Prompt cost: {links.promptCost} XLM on Stellar testnet</span>
                    <button className="primary-btn blue" onClick={runPrompt} disabled={loading}>Run prompt</button>
                  </div>
                </div>
              </>
            )}

            {mode === 'image' && (
              <div className="image-grid">
                <div className="image-controls">
                  <label>Image prompt</label>
                  <textarea value={imagePrompt} onChange={(e) => setImagePrompt(e.target.value)} />
                  <button className="starter-item" onClick={() => setImagePrompt('Create a futuristic white, black, and blue dashboard visual for Mushee Cloud.')}>Futuristic dashboard visual</button>
                  <button className="starter-item" onClick={() => setImagePrompt('Generate a soft premium abstract hero background with glass panels and subtle blue lighting.')}>Premium abstract hero</button>
                  <button className="starter-item" onClick={() => setImagePrompt('Design a clean AI product poster with Stellar testnet and SHX settlement positioning.')}>AI product poster</button>
                  <button className="primary-btn" onClick={runImagePrompt} disabled={loading}>Generate image</button>
                </div>
                <div className="image-preview">
                  <div className="image-preview-inner">
                    <h3>Image output preview</h3>
                    <p>
                      Wire your preferred image generation route here. The request already follows the same payment flow as chat, so this panel is ready for rendered image outputs.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {mode === 'tasks' && (
              <div className="task-grid">
                {[
                  ['Write taxes', 'Generate tax-style summaries and structured financial notes.'],
                  ['Draft content', 'Create launch announcements, grant drafts, and social posts.'],
                  ['Research mode', 'Summarize concepts and prepare structured responses quickly.']
                ].map(([title, copy]) => (
                  <article className="task-card" key={title}>
                    <h3>{title}</h3>
                    <p>{copy}</p>
                    <button className="secondary-btn">Open task</button>
                  </article>
                ))}
              </div>
            )}

            {mode === 'vault' && (
              <div className="vault-state">
                <h3>Vault coming soon</h3>
                <p>Reserve this section for premium actions, token tools, or future SHX-based flows on mainnet.</p>
              </div>
            )}
          </section>

          <aside className="right-rail">
            <section className="side-card">
              <h3>Flow</h3>
              <p>How Mushee Cloud works today</p>
              <div className="steps">
                {[
                  'Connect a Stellar wallet such as Freighter.',
                  'Use testnet XLM to simulate on-chain usage payments.',
                  'Verify treasury settlement and run Gemini actions.',
                  'Move the same architecture to SHX on Stellar mainnet.'
                ].map((step, index) => (
                  <div className="step" key={step}>
                    <span>{index + 1}</span>
                    <p>{step}</p>
                  </div>
                ))}
              </div>
            </section>

            <section className="side-card">
              <h3>Project details</h3>
              <p>For ecosystem reviewers</p>
              <div className="wallet-info">
                <div><strong>Website:</strong> <a href={links.website} target="_blank" rel="noreferrer">mushee.xyz</a></div>
                <div><strong>Twitter:</strong> <a href={links.twitter} target="_blank" rel="noreferrer">@mushee_io</a></div>
                <div><strong>Treasury:</strong> <span className="address-line">{treasury}</span></div>
                <div><strong>Model:</strong> Google Gemini</div>
              </div>
            </section>
          </aside>
        </div>
      </main>
    </div>
  );
}
