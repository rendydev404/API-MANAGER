import React, { useState } from 'react';
import { Check, Copy, Terminal } from 'lucide-react';
import { useToast } from '../ui/ToastProvider';

export const QuickstartPanel: React.FC = () => {
  const { notify } = useToast();
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://your-proxy.vercel.app';

  const snippets = [
    {
      id: 'claude-code',
      title: '1. Claude Code CLI / Terminal',
      desc: 'Arahkan ANTHROPIC_BASE_URL ke domain proxy Anda dan masukkan Virtual API Key (sk-proxy-...).',
      code: `export ANTHROPIC_BASE_URL="${origin}"
export ANTHROPIC_API_KEY="sk-proxy-paste-key-anda-disini"

claude`,
    },
    {
      id: 'ts-sdk',
      title: '2. TypeScript / Node.js (@anthropic-ai/sdk)',
      desc: 'Kompatibel 100% dengan SDK resmi Anthropic baik non-streaming maupun streaming SSE.',
      code: `import Anthropic from '@anthropic-ai/sdk';

const anthropic = new Anthropic({
  baseURL: '${origin}',
  apiKey: 'sk-proxy-paste-key-anda-disini',
});

const msg = await anthropic.messages.create({
  model: 'claude-sonnet-5-5',
  max_tokens: 1024,
  messages: [{ role: 'user', content: 'Halo Claude!' }],
});`,
    },
    {
      id: 'py-sdk',
      title: '3. Python (anthropic SDK)',
      desc: 'Gunakan parameter base_url pada klien Anthropic Python.',
      code: `from anthropic import Anthropic

client = Anthropic(
    base_url="${origin}",
    api_key="sk-proxy-paste-key-anda-disini",
)

message = client.messages.create(
    model="claude-sonnet-5-5",
    max_tokens=1024,
    messages=[{"role": "user", "content": "Halo Claude!"}],
)`,
    },
    {
      id: 'curl',
      title: '4. Direct HTTP / cURL (Streaming SSE)',
      desc: 'Mendukung header x-api-key maupun Authorization: Bearer.',
      code: `curl ${origin}/v1/messages \\
  -H "content-type: application/json" \\
  -H "x-api-key: sk-proxy-paste-key-anda-disini" \\
  -H "anthropic-version: 2023-06-01" \\
  -d '{
    "model": "claude-sonnet-5-5",
    "max_tokens": 512,
    "stream": true,
    "messages": [{"role": "user", "content": "Jelaskan Rust secara singkat"}]
  }'`,
    },
  ];

  const handleCopy = async (id: string, code: string) => {
    await navigator.clipboard.writeText(code);
    setCopiedId(id);
    notify('Snippet kode berhasil disalin');
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-claude-border bg-claude-surface p-6 shadow-claudeCard">
        <div className="flex items-center gap-2.5">
          <Terminal className="h-5 w-5 text-claude-clay" />
          <h2 className="font-serif text-xl font-semibold text-claude-ink">
            Panduan Integrasi Cepat (Drop-in Anthropic Proxy)
          </h2>
        </div>
        <p className="mt-1 text-xs text-claude-muted">
          Endpoint proxy Rust berjalan di <code className="font-mono text-claude-ink">{origin}/v1/messages</code>{' '}
          dengan overhead sub-5ms. Saat pemakaian menyentuh batas dolar key, proxy otomatis
          mengembalikan error rate-limit tanpa memotong kredit API Claude utama Anda lagi.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {snippets.map((s) => (
          <div
            key={s.id}
            className="flex flex-col justify-between rounded-2xl border border-claude-border bg-claude-surface p-5 shadow-claudeCard"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-serif text-base font-semibold text-claude-ink">{s.title}</h3>
                <button
                  type="button"
                  onClick={() => handleCopy(s.id, s.code)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-claude-border bg-claude-bg px-2.5 py-1 text-xs font-medium text-claude-ink hover:bg-claude-subtle"
                >
                  {copiedId === s.id ? (
                    <Check className="h-3.5 w-3.5 text-claude-sage" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 text-claude-clay" />
                  )}
                  {copiedId === s.id ? 'Tersalin' : 'Copy'}
                </button>
              </div>
              <p className="mt-1 text-xs text-claude-muted">{s.desc}</p>
            </div>
            <pre className="mt-3 overflow-x-auto rounded-xl border border-claude-border bg-claude-bg p-3.5 font-mono text-xs leading-relaxed text-claude-ink">
              <code>{s.code}</code>
            </pre>
          </div>
        ))}
      </div>
    </div>
  );
};
