#!/usr/bin/env node
/**
 * vm-fake-provider.cjs — fake OpenAI-compatible model server for the KaihongOS VM.
 *
 * Runs INSIDE the VM with the on-device node in --jitless mode (no WASM, no
 * fetch): node core modules only, binds 127.0.0.1 only, needs no real key.
 * It stands in for the model service behind the VM-local hmh kernel so the app
 * can hold a real streaming conversation without any network access.
 *
 *   GET  /v1/models           -> { object: "list", data: [{ id: "vm-fake", object: "model" }] }
 *   POST /v1/chat/completions -> looks at the LAST user message:
 *     (default)        SSE: 1 reasoning_content piece, then 12 text pieces,
 *                      finish_reason=stop, usage; stream=false -> plain JSON
 *     FAKE_SLOW        wait 8s before the first byte
 *     FAKE_FAIL_429    HTTP 429 {"error":{"message":"fake rate limit"}}, no Retry-After
 *     FAKE_FAIL_DOWN   close the socket without answering
 *     FAKE_TOOL_WRITE  answer with ONE tool call: write_file {path, content}
 *                      (content = 深开鸿本地内核写文件成功). After the tool result
 *                      comes back (the last message is role=tool) -> default text.
 *     FAKE_TOOL_RISKY  answer with ONE tool call: run_command {command} that
 *                      triggers an approval card under approval=ask (mkdir outside
 *                      the workspace). After a tool result -> text "已按要求取消"
 *                      when the tool reported not-run / refusal, else default text.
 *
 * Tool names + argument schemas follow the real kernel registry
 * (packages/agent/src/tools.ts: write_file / run_command). Tool calls are
 * streamed as OpenAI delta.tool_calls chunks (jitless node has no fetch; the
 * kernel's provider parses SSE itself).
 * Each request prints one stdout line: time, stream flag, matched marker.
 * Nothing else from the request is logged.
 */
'use strict';

const http = require('node:http');

const HOST = '127.0.0.1';
const PORT = Number(process.env.VM_FAKE_PORT || 5099);
const SLOW_MS = Number(process.env.VM_FAKE_SLOW_MS || 8000);
const PIECES = 12;
const REASONING = '替身模型思考中';
const ANSWER = '深开鸿本地内核回复:这是虚拟机里的内核经本机模型服务返回的第 N 次应答。';
const SSE_PACE_MS = Number(process.env.VM_FAKE_PACE_MS || 250);

let seq = 0;

function stamp() {
  return new Date().toISOString();
}

/** Split the answer text into PIECES pieces of (almost) equal length (never
 *  split a surrogate pair). */
function splitPieces(text, n) {
  const step = Math.max(1, Math.ceil(text.length / n));
  const out = [];
  for (let i = 0; i < text.length; i += step) {
    let end = Math.min(text.length, i + step);
    const code = text.charCodeAt(end - 1);
    if (end < text.length && code >= 0xd800 && code <= 0xdbff) end += 1;
    out.push(text.slice(i, end));
  }
  return out;
}

function lastUserText(body) {
  try {
    const msgs = Array.isArray(body.messages) ? body.messages : [];
    for (let i = msgs.length - 1; i >= 0; i--) {
      const m = msgs[i];
      if (!m || m.role !== 'user') continue;
      const c = m.content;
      if (typeof c === 'string') return c;
      if (Array.isArray(c)) {
        const t = c.filter(p => p && typeof p.text === 'string').map(p => p.text);
        if (t.length) return t.join('\n');
      }
    }
  } catch {
    /* fall through to default */
  }
  return '';
}

function markerOf(text) {
  if (text.includes('FAKE_FAIL_429')) return 'FAKE_FAIL_429';
  if (text.includes('FAKE_FAIL_DOWN')) return 'FAKE_FAIL_DOWN';
  if (text.includes('FAKE_SLOW')) return 'FAKE_SLOW';
  if (text.includes('FAKE_TOOL_WRITE')) return 'FAKE_TOOL_WRITE';
  if (text.includes('FAKE_TOOL_RISKY')) return 'FAKE_TOOL_RISKY';
  return 'default';
}

/** The last message is the tool result of the call we emitted: the loop is
 *  done with the tool and the next answer is plain text. */
function lastMessageRole(body) {
  const msgs = Array.isArray(body.messages) ? body.messages : [];
  const last = msgs[msgs.length - 1];
  return last && typeof last.role === 'string' ? last.role : '';
}

/** Tool-result text of the last message (for the "was it refused?" check). */
function lastToolText(body) {
  const msgs = Array.isArray(body.messages) ? body.messages : [];
  const last = msgs[msgs.length - 1];
  if (!last || last.role !== 'tool') return '';
  const c = last.content;
  return typeof c === 'string' ? c : Array.isArray(c) ? c.map(p => p && p.text || '').join('') : '';
}

const WRITE_CONTENT = '深开鸿本地内核写文件成功';
// mkdir of a directory outside the session cwd: harmless, and run_command is
// needsApproval=true in the kernel, so under approval=ask this always raises
// a card (the VM has no approved-rules.json).
const RISKY_COMMAND = 'mkdir -p /data/local/tmp/hmh-loc3-risky && echo risky-ok';

/** One tool call as OpenAI-style streaming deltas (index 0, no id reuse). */
function toolCallChunks(name, args) {
  const callId = 'call_vm_fake_' + (++seq);
  const argsStr = JSON.stringify(args);
  const pieces = [];
  pieces.push(sseChunk({ role: 'assistant', content: '', tool_calls: [{ index: 0, id: callId, type: 'function', function: { name, arguments: '' } }] }));
  // one argument chunk is enough; keep it a single piece for a lenient parser
  pieces.push(sseChunk({ tool_calls: [{ index: 0, function: { arguments: argsStr } }] }));
  const tail = JSON.parse(sseChunk({}, 'tool_calls').slice(6));
  tail.usage = { prompt_tokens: 0, completion_tokens: argsStr.length, total_tokens: argsStr.length };
  pieces.push('data: ' + JSON.stringify(tail) + '\n\n');
  pieces.push('data: [DONE]\n\n');
  return pieces;
}

function toolCallAnswer(marker) {
  if (marker === 'FAKE_TOOL_WRITE') {
    return { name: 'write_file', args: { path: 'hello-local.txt', content: WRITE_CONTENT } };
  }
  return { name: 'run_command', args: { command: RISKY_COMMAND } };
}

/** One tool-call turn (LOC-3): first request -> the tool call; the request
 *  that carries the tool result -> text. Marker never matches on the second
 *  request unless the user text still holds it, so callers pass it in. */
async function toolTurn(marker, body, stream, res) {
  const promptTokens = JSON.stringify(body.messages || []).length;
  const role = lastMessageRole(body);
  if (role !== 'tool') {
    const call = toolCallAnswer(marker);
    console.log(`${stamp()}   -> tool_call ${call.name}`);
    if (stream) {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      for (const c of toolCallChunks(call.name, call.args)) res.write(c);
      return res.end();
    }
    return writeJson(res, 200, {
      id: 'chatcmpl-vm-fake',
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: 'vm-fake',
      choices: [{ index: 0, message: { role: 'assistant', content: null, tool_calls: [{ id: 'call_vm_fake_' + seq, type: 'function', function: { name: call.name, arguments: JSON.stringify(call.args) } }] }, finish_reason: 'tool_calls' }],
      usage: { prompt_tokens: promptTokens, completion_tokens: JSON.stringify(call.args).length, total_tokens: 0 },
    });
  }
  // second turn: the tool result is in. A refused / not-run tool (the user
  // declined the card) answers "已按要求取消"; otherwise the default text.
  const toolText = lastToolText(body);
  const refused = /not run|refused|declined|denied|cancelled|canceled/i.test(toolText);
  console.log(`${stamp()}   -> after tool result refused=${refused}`);
  const n = ++seq;
  const finalText = (marker === 'FAKE_TOOL_RISKY' && refused) ? '已按要求取消' : ANSWER.replace('第 N 次', `第 ${n} 次`);
  const finalPieces = splitPieces(finalText, PIECES);
  const finalUsage = { prompt_tokens: promptTokens, completion_tokens: finalText.length, total_tokens: promptTokens + finalText.length };
  if (stream) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write(sseChunk({ role: 'assistant', content: '', reasoning_content: REASONING }));
    for (const piece of finalPieces) {
      await sleep(SSE_PACE_MS);
      if (res.destroyed || res.writableEnded) return;
      res.write(sseChunk({ content: piece }));
    }
    const tail = JSON.parse(sseChunk({}, 'stop').slice(6));
    tail.usage = finalUsage;
    res.write('data: ' + JSON.stringify(tail) + '\n\n');
    res.write('data: [DONE]\n\n');
    return res.end();
  }
  writeJson(res, 200, {
    id: 'chatcmpl-vm-fake',
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model: 'vm-fake',
    choices: [{ index: 0, message: { role: 'assistant', content: finalText, reasoning_content: REASONING }, finish_reason: 'stop' }],
    usage: finalUsage,
  });
}

function writeJson(res, status, obj) {
  const payload = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function sseChunk(delta, finish) {
  return 'data: ' + JSON.stringify({
    id: 'chatcmpl-vm-fake',
    object: 'chat.completion.chunk',
    created: Math.floor(Date.now() / 1000),
    model: 'vm-fake',
    choices: [{ index: 0, delta, finish_reason: finish || null }],
  }) + '\n\n';
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function readBody(req, cb) {
  const chunks = [];
  let size = 0;
  req.on('data', c => {
    size += c.length;
    if (size <= 4 * 1024 * 1024) chunks.push(c);
  });
  req.on('end', () => {
    let body = {};
    try {
      body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    } catch {
      body = {};
    }
    cb(body);
  });
  req.on('error', () => cb({}));
}

const server = http.createServer((req, res) => {
  const url = (req.url || '/').split('?')[0];
  if (req.method === 'GET' && url === '/v1/models') {
    console.log(`${stamp()} GET /v1/models`);
    return writeJson(res, 200, { object: 'list', data: [{ id: 'vm-fake', object: 'model', owned_by: 'vm-fake' }] });
  }
  if (req.method === 'POST' && url === '/v1/chat/completions') {
    return readBody(req, body => {
      const stream = body.stream === true;
      const marker = markerOf(lastUserText(body));
      console.log(`${stamp()} POST /v1/chat/completions stream=${stream} marker=${marker}`);

      if (marker === 'FAKE_FAIL_429') {
        return writeJson(res, 429, { error: { message: 'fake rate limit', type: 'rate_limit_error', code: 'rate_limited' } });
      }
      if (marker === 'FAKE_FAIL_DOWN') {
        req.socket.destroy();
        return;
      }
      // the tool-call branch paces its SSE pieces (await), so it runs as its own async task
      if (marker === 'FAKE_TOOL_WRITE' || marker === 'FAKE_TOOL_RISKY') {
        void (async () => {
          try { await toolTurn(marker, body, stream, res); }
          catch (err) { console.log(`${stamp()} tool-turn error ${err && err.message}`); try { res.destroy(); } catch { /* gone */ } }
        })();
        return;
      }

      const n = ++seq;
      const answer = ANSWER.replace('第 N 次', `第 ${n} 次`);
      const pieces = splitPieces(answer, PIECES);
      const promptTokens = JSON.stringify(body.messages || []).length;
      const usage = { prompt_tokens: promptTokens, completion_tokens: answer.length, total_tokens: promptTokens + answer.length };

      const start = async () => {
        if (marker === 'FAKE_SLOW') await sleep(SLOW_MS);
        if (stream) {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive',
          });
          res.write(sseChunk({ role: 'assistant', content: '', reasoning_content: REASONING }));
          for (const piece of pieces) {
            await sleep(SSE_PACE_MS);
            // the client may have gone away during the pace sleep
            if (res.destroyed || res.writableEnded) return;
            res.write(sseChunk({ content: piece }));
          }
          const tail = JSON.parse(sseChunk({}, 'stop').slice(6));
          tail.usage = usage;
          res.write('data: ' + JSON.stringify(tail) + '\n\n');
          res.write('data: [DONE]\n\n');
          return res.end();
        }
        writeJson(res, 200, {
          id: 'chatcmpl-vm-fake',
          object: 'chat.completion',
          created: Math.floor(Date.now() / 1000),
          model: 'vm-fake',
          choices: [{ index: 0, message: { role: 'assistant', content: answer, reasoning_content: REASONING }, finish_reason: 'stop' }],
          usage,
        });
      };
      start().catch(err => {
        console.log(`${stamp()} handler error ${err && err.message}`);
        try { res.destroy(); } catch { /* already gone */ }
      });
    });
    return;
  }
  writeJson(res, 404, { error: { message: 'not found: ' + req.method + ' ' + url } });
});

server.on('clientError', (err, socket) => {
  // FAKE_FAIL_DOWN and other abrupt client closes land here; keep serving.
  try { socket.destroy(); } catch { /* already gone */ }
});

server.listen(PORT, HOST, () => {
  console.log(`${stamp()} vm-fake-provider listening on http://${HOST}:${PORT}/v1 (model vm-fake)`);
});

process.on('SIGTERM', () => server.close(() => process.exit(0)));
process.on('SIGINT', () => server.close(() => process.exit(0)));
