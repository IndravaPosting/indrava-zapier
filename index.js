// The Indrava app for the Zapier Platform CLI. Every call is the public REST API (/api/v1);
// register and push it with the Zapier CLI (see README).
const { version: platformVersion } = require("zapier-platform-core");
const { version } = require("./package.json");

const api = (bundle, path) => `${bundle.authData.baseUrl.replace(/\/+$/, "")}/api/v1${path}`;
const json = (z, options) =>
  z.request({ ...options, headers: { Accept: "application/json" } }).then((r) => r.data);

const authentication = {
  type: "custom",
  fields: [
    {
      key: "apiKey",
      label: "API key",
      type: "password",
      required: true,
      helpText: "Made on the Developers screen. Scheduling needs the `posts:publish` scope.",
    },
    {
      key: "baseUrl",
      label: "API address",
      type: "string",
      required: true,
      default: "https://api.indrava.net",
      helpText: "The API's origin, without /api/v1.",
    },
  ],
  test: (z, bundle) => json(z, { url: api(bundle, "/me") }),
  connectionLabel: "{{organizationId}}",
};

// Standard Webhooks signature: the hook URL Zapier gives out is unguessable and the secret never
// reaches `perform`, so deliveries are not verified here (shortcut: upgrade when Zapier exposes subscribeData to perform).
function hook({ key, noun, event, list, sample, description }) {
  return {
    key,
    noun,
    display: { label: `New ${noun}`, description },
    operation: {
      type: "hook",
      performSubscribe: (z, bundle) =>
        json(z, {
          method: "POST",
          url: api(bundle, "/webhooks"),
          body: { url: bundle.targetUrl, events: [event] },
        }),
      performUnsubscribe: (z, bundle) =>
        json(z, {
          method: "DELETE",
          url: api(bundle, `/webhooks/${encodeURIComponent(bundle.subscribeData.id)}`),
        }),
      perform: (_z, bundle) => {
        const body = bundle.cleanedRequest;
        const id =
          bundle.rawRequest?.headers?.["webhook-id"] ?? `${body.type}:${JSON.stringify(body.data)}`;
        return [{ id, type: body.type, ...body.data }];
      },
      // used by Zapier to let a person pick sample data, and as the polling fallback
      performList: async (z, bundle) =>
        list.map
          ? (
              await json(z, { url: api(bundle, list.path), params: { limit: 5, ...list.params } })
            ).map(list.map)
          : [],
      sample,
    },
  };
}

const fromPost = (p) => ({ id: p.id, postId: p.id, status: p.status, scheduledAt: p.scheduledAt });
const triggers = {
  post_published: hook({
    key: "post_published",
    noun: "published post",
    event: "post.published",
    description: "Triggers when a post has gone out on every channel.",
    list: { path: "/posts", params: { status: ["published"] }, map: fromPost },
    sample: { id: "post_1", type: "post.published", postId: "post_1" },
  }),
  post_failed: hook({
    key: "post_failed",
    noun: "failed post",
    event: "post.failed",
    description: "Triggers when a post failed on at least one channel.",
    list: { path: "/posts", params: { status: ["failed"] }, map: fromPost },
    sample: { id: "post_1", type: "post.failed", postId: "post_1" },
  }),
  approval_requested: hook({
    key: "approval_requested",
    noun: "approval request",
    event: "approval.requested",
    description: "Triggers when a post is sent for approval.",
    list: {
      path: "/approvals",
      params: { status: "pending" },
      map: (a) => ({ id: a.id, postId: a.postId, requestedBy: a.requestedBy }),
    },
    sample: { id: "appr_1", type: "approval.requested", postId: "post_1", actorId: "user_1" },
  }),
  inbox_message: hook({
    key: "inbox_message",
    noun: "inbox message",
    event: "inbox.message_received",
    description: "Triggers when someone replies to or mentions a channel.",
    list: {
      path: "/inbox",
      params: { state: "open" },
      map: (m) => ({ id: m.id, channelId: m.channelId, authorName: m.authorName }),
    },
    sample: { id: "msg_1", type: "inbox.message_received", channelId: "ch_1", authorName: "Sam" },
  }),
  // hidden: feeds the channel dropdown
  channel_list: {
    key: "channel_list",
    noun: "channel",
    display: { label: "Channel list", description: "Channels of the workspace", hidden: true },
    operation: {
      perform: (z, bundle) => json(z, { url: api(bundle, "/channels") }),
      sample: { id: "ch_1", name: "My account", provider: "x" },
    },
  },
};

const channelField = {
  key: "channelId",
  label: "Channel",
  required: true,
  dynamic: "channel_list.id.name",
};
const textField = { key: "text", label: "Text", required: true };
const mediaField = {
  key: "mediaIds",
  label: "Media IDs",
  list: true,
  helpText: "From the Upload media action.",
};

/** The body of POST /posts. */
function postBody(input, action, extra = {}) {
  return {
    action,
    parts: [{ text: input.text, ...(input.mediaIds?.length && { mediaIds: input.mediaIds }) }],
    targets: [{ channelId: input.channelId }],
    ...extra,
  };
}
const save = (z, bundle, body) => json(z, { method: "POST", url: api(bundle, "/posts"), body });

const creates = {
  create_post: {
    key: "create_post",
    noun: "post",
    display: {
      label: "Create post",
      description: "Publishes now, or at a time you give. Needs the posts:publish scope.",
    },
    operation: {
      inputFields: [
        channelField,
        textField,
        mediaField,
        {
          key: "publishAt",
          type: "datetime",
          label: "Publish at",
          helpText: "Leave empty to publish now.",
        },
      ],
      perform: (z, bundle) => {
        const i = bundle.inputData;
        return save(
          z,
          bundle,
          i.publishAt
            ? postBody(i, "schedule", { scheduledAt: new Date(i.publishAt).toISOString() })
            : postBody(i, "now"),
        );
      },
      sample: { id: "post_1", status: "scheduled" },
    },
  },
  create_draft: {
    key: "create_draft",
    noun: "draft",
    display: { label: "Create draft", description: "Saves a draft; nothing is published." },
    operation: {
      inputFields: [channelField, textField, mediaField],
      perform: (z, bundle) => save(z, bundle, postBody(bundle.inputData, "draft")),
      sample: { id: "post_1", status: "draft" },
    },
  },
  upload_media: {
    key: "upload_media",
    noun: "media file",
    display: {
      label: "Upload media by URL",
      description: "Fetches a public file into the media library.",
    },
    operation: {
      inputFields: [{ key: "url", label: "File URL", required: true }],
      perform: (z, bundle) =>
        json(z, {
          method: "POST",
          url: api(bundle, "/media/import"),
          body: { url: bundle.inputData.url },
        }),
      sample: { id: "media_1", name: "photo.jpg", mime: "image/jpeg" },
    },
  },
  add_to_queue: {
    key: "add_to_queue",
    noun: "queued post",
    display: {
      label: "Add to queue",
      description: "Puts a post at the channel's next free queue slot.",
    },
    operation: {
      inputFields: [channelField, textField, mediaField],
      perform: async (z, bundle) => {
        const draft = await save(z, bundle, postBody(bundle.inputData, "draft"));
        return json(z, {
          method: "POST",
          url: api(bundle, `/posts/${encodeURIComponent(draft.id)}/enqueue`),
        });
      },
      sample: { id: "post_1", status: "scheduled" },
    },
  },
};

const searches = {
  find_post: {
    key: "find_post",
    noun: "post",
    display: { label: "Find post", description: "Finds a post by id." },
    operation: {
      inputFields: [{ key: "postId", label: "Post ID", required: true }],
      perform: async (z, bundle) => {
        const response = await z.request({
          url: api(bundle, `/posts/${encodeURIComponent(bundle.inputData.postId)}`),
          skipThrowForStatus: true,
        });
        return response.status === 404 ? [] : [response.data]; // an empty answer lets the Zap continue or stop
      },
      sample: { id: "post_1", status: "published" },
    },
  },
  find_channel: {
    key: "find_channel",
    noun: "channel",
    display: { label: "Find channel", description: "Finds a channel by name." },
    operation: {
      inputFields: [{ key: "name", label: "Name", required: true }],
      perform: async (z, bundle) => {
        const wanted = bundle.inputData.name.toLowerCase();
        return (await json(z, { url: api(bundle, "/channels") })).filter(
          (c) => c.name.toLowerCase() === wanted,
        );
      },
      sample: { id: "ch_1", name: "My account", provider: "x" },
    },
  },
};

module.exports = {
  version,
  platformVersion,
  authentication,
  beforeRequest: [
    (request, _z, bundle) => {
      request.headers.Authorization = `Bearer ${bundle.authData.apiKey}`;
      return request;
    },
  ],
  triggers,
  creates,
  searches,
};
