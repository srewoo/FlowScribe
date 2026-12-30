/**
 * ai.mjs: the AI path from the panel's request to the final script, against a
 * local server that speaks the OpenAI protocol. It proves what is sent, and that
 * a wrong answer is refused. It says nothing about how well a real model writes.
 *
 *   npm run build && node test/e2e/ai.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { NOTES, startApp } from './app.mjs';
import { openBrowser, recordFlows } from './record.mjs';

const upload = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'flowscribe-ai-')), 'report.txt');
fs.writeFileSync(upload, 'x');

const received = [];
let answers = []; // one function per expected request: draft in, { status, code } out
const provider = http.createServer(async (request, response) => {
  let body = '';
  for await (const chunk of request) body += chunk;
  const { messages } = JSON.parse(body);
  const prompt = messages.at(-1).content;
  received.push({ prompt, authorization: request.headers.authorization });
  const { status = 200, code = '' } = answers.shift()(prompt.match(/<script>\n([\s\S]*)\n<\/script>/)[1]);
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(status === 200 ? { choices: [{ message: { content: code } }] } : { error: { message: 'bad key' } }));
});
await new Promise(resolve => provider.listen(0, '127.0.0.1', resolve));

const renamed = (draft) => ({ code: `\`\`\`ts\n${draft.replace(/test\('[^']*'/, "test('buyer completes the form'")}\n\`\`\`` });
const withoutFinish = (draft) => ({ code: draft.split('\n').filter(line => !/Finish.*click/.test(line)).join('\n') });
const doubled = (draft) => ({ code: draft.replace(/^.*Finish.*click.*$/m, line => `${line}\n${line}`) });
const unclosed = (draft) => ({ code: draft.trimEnd().slice(0, -3) });
/** Groups the steps the way the prompt asks: every step but the first in one test.step. */
const grouped = (draft) => {
  const [start, end] = [draft.indexOf('\n\n', draft.indexOf('page.goto(')), draft.lastIndexOf('});')];
  return { code: `${draft.slice(0, start)}\n  await test.step('Complete the form', async () => {${draft.slice(start, end)}  });\n});` };
};
const refused = () => ({ status: 401 });

const { server, url } = await startApp();
const context = await openBrowser();
try {
  const { controls } = await recordFlows(context, url, upload);
  const generate = async (planned) => {
    answers = planned;
    received.length = 0;
    return context.send({ type: 'GENERATE_SCRIPT', framework: 'playwright', language: 'typescript', title: 'Flow', assertions: [], ...controls });
  };
  const settings = { enableAI: true, aiProvider: 'custom', aiModel: 'local', customBaseUrl: `http://127.0.0.1:${provider.address().port}/v1`, apiKeys: { custom: 'key-1' } };
  await context.send({ type: 'UPDATE_SETTINGS', settings: { enableAI: false } });
  const { script: draft } = await generate([]);
  await context.send({ type: 'UPDATE_SETTINGS', settings });

  let result = await generate([renamed]);
  assert.ok(result.aiUsed, `${result.fallbackReason} ${result.fallbackDetail}`);
  assert.equal(result.script.trim().replaceAll('\\"', '"'), draft.trim().replace(/test\('[^']*'/, "test('buyer completes the form'"));
  console.log('ok   an improved script is accepted, with every typed value back in place');

  const [{ prompt, authorization }] = received;
  assert.equal(authorization, 'Bearer key-1');
  for (const typed of ['ana@example.com', 's3cret', NOTES.slice(0, 12), 'red shoes', 'New "name"']) assert.ok(!prompt.includes(typed), `sent: ${typed}`);
  console.log('ok   typed values are not sent');

  await context.send({ type: 'UPDATE_SETTINGS', settings: { sendTypedValues: true } });
  await generate([renamed]);
  assert.ok(received[0].prompt.includes('ana@example.com') && !received[0].prompt.includes('s3cret'));
  console.log('ok   with the setting on, typed values are sent but masked passwords are not');

  result = await generate([withoutFinish, renamed]);
  assert.ok(result.aiUsed && received.length === 2 && /refused/.test(received[1].prompt));
  console.log('ok   a dropped step is refused and the second answer is used');

  await context.send({ type: 'UPDATE_SETTINGS', settings: { enablePOMGeneration: true } });
  result = await generate([grouped]);
  assert.ok(result.aiUsed && /test\.step/.test(result.script), `${result.fallbackReason} ${result.fallbackDetail}`);
  assert.ok(/= new \w+Page\(page\);/.test(result.script.split('page.goto(')[0]), 'page objects come before the first step');
  console.log('ok   grouped steps are accepted, with the page objects outside the group');
  await context.send({ type: 'UPDATE_SETTINGS', settings: { enablePOMGeneration: false } });

  for (const [answer, reason] of [[withoutFinish, 'steps_missing'], [doubled, 'steps_added'], [unclosed, 'syntax_error'], [() => ({}), 'empty_response'], [refused, 'api_error']]) {
    result = await generate([answer, answer]);
    assert.deepEqual([result.aiUsed, result.fallbackReason, result.script], [false, reason, draft]);
    console.log(`ok   ${reason}: the recorded script is used`);
  }
} catch (error) {
  console.error('BAD ', error);
  process.exitCode = 1;
} finally {
  await context.browser.close();
  for (const item of [server, provider]) { item.closeAllConnections(); item.close(); }
}
