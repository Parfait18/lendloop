# What I would change to run LendLoop in production

1. **Hosting.** Next.js on Vercel, Convex production deployment, n8n on a managed host or n8n Cloud behind HTTPS
   only (no tunnel), with `N8N_PROTOCOL=https`, `WEBHOOK_URL` set, basic auth / SSO on the editor and the editor
   not exposed publicly.
2. **Secrets.** Store them in a secrets manager, rotate them on a schedule, and support two active secrets during
   rotation (verify against current and previous).
3. **Real notifications.** Replace the mock node with a transactional e-mail provider through an n8n credential,
   with templates, an unsubscribe link and bounce handling.
4. **Content-Security-Policy.** Add a strict CSP with nonces once the final Clerk and Convex hostnames are known.
5. **Rate limiting.** Borrow requests already have a rolling daily cap; I would extend rate limits to the other
   mutations (for example with the Convex rate-limiter component) and to the HTTP actions per source.
6. **Durable deduplication in n8n.** Workflow static data is enough for a demo; in production I would keep
   idempotency keys in a database (Postgres or Redis) shared by all n8n workers, and run n8n in queue mode.
7. **Observability.** Sentry for the Next.js app and Convex functions, log streaming from Convex, alerting when
   notifications reach the `failed` state or when the error workflow fires, and a dashboard of delivery latency.
8. **Time zones.** Store each user's time zone and send reminders at a local hour instead of 09:00 UTC.
9. **Data lifecycle.** Retention rules for loans, notifications and logs; account deletion that anonymizes
   history; a data-processing record (GDPR) for e-mail addresses.
10. **CI/CD.** Typecheck, tests and `npx convex deploy` in CI, preview deployments per pull request, and n8n
    workflows deployed from the repository rather than edited by hand.
11. **Scale.** Precompute tool availability (a field updated by mutations) instead of reading loans per tool, and
    move the overdue scan to an index on a dedicated "due" date if volume grows.
