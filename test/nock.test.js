// Runs the app through Zapier's own tester (the real z.request pipeline, beforeRequest hooks
// included) with the HTTP layer faked by nock: nothing leaves the machine.
import { createRequire } from "node:module";
import nock from "nock";
import { afterEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const zapier = require("zapier-platform-core");
const App = require("../index.js");
const appTester = zapier.createAppTester(App);
zapier.tools.env.inject();

const authData = { apiKey: "key_1", baseUrl: "https://api.test" };
const api = () => nock("https://api.test", { reqheaders: { authorization: "Bearer key_1" } });

afterEach(() => nock.cleanAll());

describe("through the Zapier tester", () => {
  it("authenticates with GET /me", async () => {
    api().get("/api/v1/me").reply(200, { organizationId: "org_1" });
    const out = await appTester(App.authentication.test, { authData });
    expect(out.organizationId).toBe("org_1");
  });
  it("creates a draft with POST /posts", async () => {
    api()
      .post("/api/v1/posts", (b) => b.action === "draft" && b.targets[0].channelId === "c1")
      .reply(200, { id: "p1", status: "draft" });
    const out = await appTester(App.creates.create_draft.operation.perform, {
      authData,
      inputData: { channelId: "c1", text: "Hi" },
    });
    expect(out).toMatchObject({ id: "p1", status: "draft" });
  });
  it("finds a channel by name, ignoring case", async () => {
    api()
      .get("/api/v1/channels")
      .reply(200, [
        { id: "c1", name: "My Page" },
        { id: "c2", name: "Other" },
      ]);
    const out = await appTester(App.searches.find_channel.operation.perform, {
      authData,
      inputData: { name: "my page" },
    });
    expect(out.map((c) => c.id)).toEqual(["c1"]);
  });
  it("answers an empty list for a post that does not exist", async () => {
    api().get("/api/v1/posts/nope").reply(404, {});
    const out = await appTester(App.searches.find_post.operation.perform, {
      authData,
      inputData: { postId: "nope" },
    });
    expect(out).toEqual([]);
  });
  it("subscribes a hook with POST /webhooks", async () => {
    api()
      .post("/api/v1/webhooks", (b) => b.events[0] === "post.published")
      .reply(200, { id: "w1" });
    const out = await appTester(App.triggers.post_published.operation.performSubscribe, {
      authData,
      targetUrl: "https://hooks.zapier.com/x",
    });
    expect(out.id).toBe("w1");
  });
});
