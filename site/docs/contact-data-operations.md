# Contact data operations

## Production path

The homepage drawer and `/contact/` route submit the same limited workflow diagnostic payload to:

```text
/.netlify/functions/intake-form
```

The function validates size, field lengths, email format, timing and source values. It rejects unsupported methods and content types, blocks defined abuse patterns, and stores accepted fields as one record in the `contact-intake` Netlify Blobs site store (since 2026-11-30; the earlier Netlify Forms sink never registered a form because form detection is off for this site). It never logs submitted names, email addresses, workflow descriptions or challenge text.

The form fields are name, work email, company, timing, workflow or process, challenge, and source. Name, work email and challenge are required. The hidden Netlify form declaration on `/contact/` is legacy and unused.

## Data lifecycle

Netlify (Blobs storage) and the Nether Labs organizational mailbox are the approved processing systems. An internal poller opens one work item per new record for the revenue owner; the work item points to the record and never copies its content. Submissions and related correspondence may be retained for up to 24 months after the last interaction. A documented legal requirement, legal hold, active legal claim, regulatory matter or security investigation may require longer retention.

The Nether Labs privacy lead handles access, correction, deletion and complaint requests through hello@netherlabs.ai, subject to applicable law and identity verification.

## Security and monitoring

- The browser calls only the same-origin intake function.
- The function accepts JSON bodies up to 16,384 bytes.
- The function writes only to the Netlify Blobs endpoint and token Netlify injects at runtime; the endpoint must use HTTPS.
- Downstream calls time out and retry no more than three times.
- Responses disable caching and MIME sniffing.
- Logs contain stable operational metadata only, never submitted content.
- Synthetic monitoring must use the unit-test sink, not a real production submission.
- Alert when the function returns repeated 5xx responses or the Blobs store stops acknowledging writes.

## Incident handling

If delivery fails, the browser preserves a prepared diagnostic brief for user recovery. Operators should inspect function status, Blobs write acknowledgement, and non-personal logs. Do not copy live submission content into tickets, logs or chat.
