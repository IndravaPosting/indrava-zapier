import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const app = require("../index.js");

const bundle = (inputData = {}, extra = {}) => ({
  authData: { apiKey: "k", baseUrl: "https://api.test/" },
  inputData,
  ...extra,
});
/** A z whose request answers in order; returns the calls made. */
const fake = (...answers) => {
  const request = vi.fn(async () => ({ status: 200, data: answers.shift() ?? {} }));
  return { z: { request }, request };
};

describe("definition", () => {
  it("validates against Zapier's schema", () => {
    // the same compile-and-validate step `zapier validate` runs
    const { compileApp, validateApp } = require(
      join(dirname(require.resolve("zapier-platform-core")), "src/tools/schema.js"),
    );
    // compileApp rewrites the groups it is given: hand it copies
    const copy = {
      ...app,
      triggers: { ...app.triggers },
      creates: { ...app.creates },
      searches: { ...app.searches },
    };
    expect(validateApp(compileApp(copy))).toEqual([]);
  });
  it("signs every request with the key", () => {
    const req = app.beforeRequest[0]({ headers: {} }, {}, bundle());
    expect(req.headers.Authorization).toBe("Bearer k");
  });
  it("tests the key with GET /me", async () => {
    const { z, request } = fake({ organizationId: "org_1" });
    await app.authentication.test(z, bundle());
    expect(request.mock.calls[0][0]).toMatchObject({ url: "https://api.test/api/v1/me" });
  });
});

describe("hook triggers", () => {
  const t = app.triggers.post_failed.operation;
  it("subscribes for one event and unsubscribes by id", async () => {
    const { z, request } = fake({ id: "w1", secret: "s" }, {});
    const made = await t.performSubscribe(
      z,
      bundle({}, { targetUrl: "https://hooks.zapier.com/x" }),
    );
    expect(request.mock.calls[0][0]).toMatchObject({
      method: "POST",
      url: "https://api.test/api/v1/webhooks",
      body: { url: "https://hooks.zapier.com/x", events: ["post.failed"] },
    });
    await t.performUnsubscribe(z, bundle({}, { subscribeData: made }));
    expect(request.mock.calls[1][0]).toMatchObject({
      method: "DELETE",
      url: "https://api.test/api/v1/webhooks/w1",
    });
  });
  it("flattens a delivery and uses the webhook-id as the dedupe id", () => {
    const out = t.perform(
      {},
      bundle(
        {},
        {
          cleanedRequest: { type: "post.failed", data: { postId: "p" } },
          rawRequest: { headers: { "webhook-id": "msg_9" } },
        },
      ),
    );
    expect(out).toEqual([{ id: "msg_9", type: "post.failed", postId: "p" }]);
  });
  it("polling fallback lists failed posts", async () => {
    const { z, request } = fake([{ id: "p1", status: "failed", scheduledAt: null }]);
    expect(await t.performList(z, bundle())).toEqual([
      { id: "p1", postId: "p1", status: "failed", scheduledAt: null },
    ]);
    expect(request.mock.calls[0][0].params).toEqual({ limit: 5, status: ["failed"] });
  });
  it("covers the four events", () => {
    expect(
      ["post_published", "post_failed", "approval_requested", "inbox_message"].every(
        (k) => app.triggers[k],
      ),
    ).toBe(true);
  });
});

describe("actions", () => {
  const input = { channelId: "c1", text: "Hi", mediaIds: ["m1"] };
  it("create draft, scheduled post and immediate post call POST /posts", async () => {
    const body = (n) => request.mock.calls[n][0].body;
    const { z, request } = fake({}, {}, {});
    await app.creates.create_draft.operation.perform(z, bundle(input));
    await app.creates.create_post.operation.perform(
      z,
      bundle({ ...input, publishAt: "2027-01-31T09:00:00Z" }),
    );
    await app.creates.create_post.operation.perform(z, bundle(input));
    expect(body(0)).toMatchObject({
      action: "draft",
      parts: [{ text: "Hi", mediaIds: ["m1"] }],
      targets: [{ channelId: "c1" }],
    });
    expect(body(1)).toMatchObject({ action: "schedule", scheduledAt: "2027-01-31T09:00:00.000Z" });
    expect(body(2).action).toBe("now");
  });
  it("add to queue saves a draft then enqueues it", async () => {
    const { z, request } = fake({ id: "p1" }, { id: "p1", status: "scheduled" });
    await app.creates.add_to_queue.operation.perform(z, bundle(input));
    expect(request.mock.calls[1][0]).toMatchObject({
      method: "POST",
      url: "https://api.test/api/v1/posts/p1/enqueue",
    });
  });
  it("uploads media by URL", async () => {
    const { z, request } = fake({ id: "m1" });
    await app.creates.upload_media.operation.perform(z, bundle({ url: "https://x/y.png" }));
    expect(request.mock.calls[0][0]).toMatchObject({
      url: "https://api.test/api/v1/media/import",
      body: { url: "https://x/y.png" },
    });
  });
  it("searches: a missing post is an empty result, a channel is found by name", async () => {
    const miss = { z: { request: vi.fn(async () => ({ status: 404, data: {} })) } };
    expect(
      await app.searches.find_post.operation.perform(miss.z, bundle({ postId: "nope" })),
    ).toEqual([]);
    const { z } = fake([
      { id: "c1", name: "My Account" },
      { id: "c2", name: "Other" },
    ]);
    expect(
      await app.searches.find_channel.operation.perform(z, bundle({ name: "my account" })),
    ).toEqual([{ id: "c1", name: "My Account" }]);
  });
  it("offers channels in a dropdown", () => {
    expect(app.creates.create_post.operation.inputFields[0].dynamic).toBe("channel_list.id.name");
  });
});
