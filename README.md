# indrava-zapier

[![CI](https://github.com/IndravaPosting/indrava-zapier/actions/workflows/ci.yml/badge.svg)](https://github.com/IndravaPosting/indrava-zapier/actions/workflows/ci.yml)

The [Indrava](https://indrava.net) app for [Zapier](https://zapier.com), built with the Zapier
Platform CLI. Every call is the public REST API (`https://api.indrava.net/api/v1`).

- Authentication: API key, tested with `GET /me`.
- Triggers (instant, REST hooks; each subscribes with `POST /webhooks` and unsubscribes with
  `DELETE /webhooks/{id}`, with a polling list as fallback): published post, failed post,
  approval requested, new inbox message.
- Actions: create post (now or at a time), create draft, upload media by URL, add to queue.
- Searches: find post, find channel. The channel field is a dropdown fed by the API.

## Use it

Once the app is listed, add "Indrava" in the Zap editor and connect with an API key from
Developers in the [Indrava app](https://app.indrava.net). Scheduling and publishing need the
`posts:publish` scope; without it "Create post" is refused, use "Create draft".

30-second Zap: trigger "New RSS item", action Indrava "Create draft" with a channel and the
item title and link as text; review and schedule the draft in Indrava.

## Develop

    npm ci
    npm test            # schema validation, every request with fetch mocked, and nock runs
                        # through Zapier's app tester
    npx zapier validate # needs `zapier login`

To run your own copy: `npx zapier register "Indrava"` then `npx zapier push` with a Zapier
account (the account that owns the app), invite testers, and submit for review.

## Notes

Deliveries are not signature-checked in `perform`: the hook URL Zapier issues is unguessable and
the signing secret is not exposed to `perform`.

## Links

Docs https://indrava.forumulate.com, other integrations https://github.com/IndravaPosting.

## License

MIT
