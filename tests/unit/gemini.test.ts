// The Gemini adapter against a small local server that plays Google. No real AI calls.
import { createServer, type IncomingHttpHeaders, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, test } from "vitest";
import { AiProviderError } from "../../src/lib/aiClient.js";
import { createGeminiVision } from "../../src/lib/gemini.js";

const KEY = "secret-key";
const request = {
  instructions: "Label this photo",
  image: { data: Buffer.from("photo"), mimeType: "image/jpeg" },
  answerSchema: { type: "object" },
};

const cleanUps: Array<() => void> = [];
afterEach(() => cleanUps.splice(0).forEach((cleanUp) => cleanUp()));

async function fakeGoogle(answer: (res: ServerResponse) => void, timeoutMs?: number) {
  const seen: Array<{ url: string; headers: IncomingHttpHeaders; body: any }> = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    seen.push({ url: req.url ?? "", headers: req.headers, body: JSON.parse(body) });
    answer(res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanUps.push(() => {
    server.closeAllConnections();
    server.close();
  });
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { vision: createGeminiVision({ apiKey: KEY, model: "test-model", baseUrl, timeoutMs }), seen };
}

const reply = (body: unknown, status = 200) => (res: ServerResponse) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
};

async function errorFrom(work: Promise<unknown>): Promise<AiProviderError> {
  const error = await work.then(
    () => undefined,
    (e: unknown) => e,
  );
  if (!(error instanceof AiProviderError)) throw new Error(`expected an AiProviderError, got ${error}`);
  return error;
}

test("sends the photo and the rules, and returns the answer with its tokens", async () => {
  const { vision, seen } = await fakeGoogle(
    reply({
      candidates: [{ content: { parts: [{ text: '{"a":' }, { text: "1}" }] }, finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: 1100, candidatesTokenCount: 90, thoughtsTokenCount: 10 },
    }),
  );

  // Thinking is billed as output, so its 10 tokens are counted too.
  expect(await vision.describeImage(request)).toEqual({
    text: '{"a":1}',
    usage: { inputTokens: 1100, outputTokens: 100 },
  });

  expect(seen).toHaveLength(1);
  expect(seen[0]?.url).toBe("/models/test-model:generateContent");
  expect(seen[0]?.headers["x-goog-api-key"]).toBe(KEY);
  expect(seen[0]?.body).toMatchObject({
    systemInstruction: { parts: [{ text: "Label this photo" }] },
    contents: [
      { parts: [{ inlineData: { mimeType: "image/jpeg", data: Buffer.from("photo").toString("base64") } }] },
    ],
    generationConfig: { responseMimeType: "application/json", responseJsonSchema: { type: "object" } },
  });
});

test.each([
  ["a blocked photo", { promptFeedback: { blockReason: "SAFETY" } }, "SAFETY"],
  ["an answer that was cut off", { candidates: [{ finishReason: "MAX_TOKENS" }] }, "MAX_TOKENS"],
  ["no answer at all", {}, "no answer"],
])("says why there is no full answer: %s", async (_name, body, stoppedBecause) => {
  const { vision } = await fakeGoogle(reply(body));
  expect(await vision.describeImage(request)).toMatchObject({ stoppedBecause });
});

describe("errors say whether trying again can help", () => {
  test.each([
    [429, true],
    [500, true],
    [503, true],
    [400, false],
    [403, false],
    [404, false],
  ])("%i: %s", async (status, isTemporary) => {
    const { vision, seen } = await fakeGoogle(reply({ error: { message: "the reason" } }, status));
    const error = await errorFrom(vision.describeImage(request));
    expect(error.message).toBe(`Gemini answered ${status}: the reason`);
    expect(error.isTemporary).toBe(isTemporary);
    expect(error.message).not.toContain(KEY);
    // One call is one call. Hidden retries would be missing from the cost log.
    expect(seen).toHaveLength(1);
  });

  test("a web page instead of JSON", async () => {
    const { vision } = await fakeGoogle(reply("<html>Bad gateway</html>", 502));
    expect((await errorFrom(vision.describeImage(request))).message).toContain("no reason given");
  });

  test("an answer that never comes", async () => {
    const { vision } = await fakeGoogle(() => {}, 50);
    const error = await errorFrom(vision.describeImage(request));
    expect(error).toMatchObject({ message: "Gemini did not answer within 50 ms", isTemporary: true });
  });

  test("a server that is not there", async () => {
    const vision = createGeminiVision({ apiKey: KEY, model: "m", baseUrl: "http://127.0.0.1:1" });
    const error = await errorFrom(vision.describeImage(request));
    expect(error).toMatchObject({ message: "Gemini could not be reached", isTemporary: true });
  });
});
