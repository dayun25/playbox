import postgres from 'npm:postgres@3.4.7';
import type { Query, Transaction } from './db.ts';
import { createHandler } from './handler.ts';

const url = Deno.env.get('PLAYBOX_DB_URL') || Deno.env.get('SUPABASE_DB_URL');
if (!url) throw new Error('Missing database configuration');
const sql = postgres(url, {
  prepare: false,
  max: 1,
  idle_timeout: 45,
  connect_timeout: 5,
  ssl: ['127.0.0.1', 'localhost'].includes(new URL(url).hostname) ? false : 'require',
});
const transaction: Transaction = (work) =>
  sql.begin(async (tx) => {
    // SQL text comes exclusively from our modules. All external values are bound parameters.
    const query: Query = async <T>(statement: string, ...args: (string | number | boolean | null)[]) => {
      const rows = await tx.unsafe(statement, args).execute();
      return Array.from(rows) as T[];
    };
    return await work(query);
  });
const published: Record<string, string> = JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') || '{}');
const keys = [...Object.values(published), Deno.env.get('SUPABASE_ANON_KEY') || ''];
const sample = Number(Deno.env.get('PLAYBOX_PERF_SAMPLE_RATE') ?? '0.1');
const githubToken = Deno.env.get('PLAYBOX_GITHUB_ISSUE_TOKEN')?.trim() || '';
Deno.serve(createHandler(transaction, keys, sample >= 0 && sample <= 1 ? sample : 0.1, githubToken));
