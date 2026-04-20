# Gmail Auto Batch Sending Design

## Summary

This design extends the existing local SMTP mail sender with a new `자동 분할 발송` mode for Gmail personal accounts.

The current product already supports one-shot sending to up to 500 recipients with preview, attachments, and per-recipient results. The new mode keeps that flow intact and adds a separate campaign-based path that sends only a safe daily subset, then automatically resumes the remaining queue on later days.

The main user problem is not template editing or list upload. It is Gmail daily sending limits interrupting a promotional campaign. The solution is a conservative queueing layer that:

- keeps the existing immediate send mode unchanged
- adds a separate auto-batch mode
- automatically recommends a safe daily batch size with internal margin
- shows the user how many will go out today and how many remain
- requires one initial confirmation, then continues on later days automatically
- records individual failures without stopping the overall batch

## Goals

- Preserve the current immediate-send workflow without regressions.
- Add a distinct auto-batch mode for Gmail personal accounts.
- Show the operator the two key numbers first: `today send count` and `remaining queued count`.
- Queue recipients across multiple days so campaigns do not stop at Gmail limits.
- Require one initial review, then continue daily sends automatically.
- Continue sending even if some individual recipients fail.

## Non-Goals

- Support general SMTP providers in this first version.
- Build a marketing automation platform.
- Add open tracking, click tracking, A/B testing, or segmentation.
- Introduce complex scheduling UI.
- Stop the whole campaign after a small number of recipient failures.

## Existing Context

From the current project state:

- The app is a local web app running on the user's PC.
- Recipient input already supports text paste and CSV upload.
- CSV rules already center on `email` as required and `name` as optional.
- Duplicate email removal already exists.
- Preview and send-result reporting already exist.

This means the correct design is an extension of the current system, not a rewrite and not a new separate product.

## User and Use Case

Primary user:

- A company marketing operator sending a new promotion announcement.

Constraints:

- Uses a Gmail personal account.
- Wants free sending first.
- Has a consented customer list.
- Does not need advanced campaign analytics in the first version.

Core job:

- Upload recipients, prepare a template, and let the app send safely over multiple days without manually splitting the list.

## Product Decision

The product will offer two send modes:

- `즉시 발송`
- `자동 분할 발송`

The existing immediate send path stays as-is.

The new auto-batch path is recommended when the user expects Gmail daily-limit pressure. It creates a campaign queue instead of sending the entire audience in one pass.

## Recommended Approach and Rationale

Recommended approach:

- Add a separate auto-batch campaign layer on top of the existing send pipeline.

Why this is the right approach:

- It preserves the current user flow and minimizes regression risk.
- It avoids changing the behavior of the existing send button.
- It reuses the current preview and mail-send logic.
- It localizes the new behavior to queueing, scheduling, and campaign status.

Alternatives considered:

1. Automatically decide whether to split on the normal send button.
   - Simpler surface area.
   - Rejected because it hides too much behavior and creates operator confusion.

2. Build a completely separate campaign product.
   - Cleaner conceptual boundary.
   - Rejected because it is too heavy for the current project size and duplicates existing send functionality.

## UX Design

### 1. Compose Screen

Keep the existing compose inputs and add a send-mode selector:

- `즉시 발송`
- `자동 분할 발송`

If the user keeps immediate mode, behavior remains unchanged.

If the user chooses auto-batch mode, the app creates a campaign draft instead of sending all recipients immediately.

### 2. Initial Auto-Batch Confirmation

Before the first auto-batch run starts, show one confirmation screen with:

- total valid recipients
- today's planned send count
- remaining queued count
- first automatic next-send time
- 1-3 rendered preview samples

The user approves this once. Daily continuation after that does not require repeated confirmations.

### 3. Campaign Status Screen

Provide a lightweight operations view, not a full analytics dashboard.

Display:

- campaign name
- current status
- today send count
- cumulative sent count
- failed count
- remaining queued count
- next automatic send time
- recent failures

The operator should understand campaign state in a few seconds.

## System Design

The extension adds three main concepts:

### Campaign

A campaign is the long-lived unit for auto-batch sending.

It stores:

- selected recipient set
- subject/body snapshot
- campaign status
- next scheduled run time
- mode metadata for auto-batch sending

### Campaign Recipient State

Each recipient in a campaign has independent state:

- `queued`
- `scheduled`
- `sending`
- `sent`
- `failed`

This state model allows the app to continue over many days and avoid duplicates.

### Scheduler and Worker

The scheduler determines which recipients should be sent today.

The worker uses the current send pipeline to actually deliver those recipients.

This boundary is important. The new feature should change `who is sent now`, not rewrite `how one email is sent`.

## Gmail Limit Strategy

This version supports Gmail personal accounts only.

The app will not promise perfect automatic detection of Gmail limits. Instead, it will use:

- a conservative internal recommended daily limit
- an internal safety margin below that recommendation

This gives the user a mostly automatic experience without pretending the system can know Gmail's exact live quota state.

User-facing behavior:

- The user does not need to type a daily limit in the first version.
- The app computes today's planned count internally.
- The UI surfaces the result as `today send count`.

## Data Flow

1. User prepares recipients and content in the existing compose flow.
2. User selects `자동 분할 발송`.
3. App validates recipients and removes duplicates.
4. App computes a safe first-day send count.
5. App creates a campaign plus recipient queue states.
6. User reviews the initial confirmation screen and starts the campaign.
7. Worker sends today's scheduled subset.
8. Successful recipients become `sent`.
9. Failed recipients become `failed`.
10. Remaining recipients stay `queued`.
11. On the next scheduled day, the scheduler promotes the next safe subset from `queued` to `scheduled`.
12. The cycle repeats until there are no queued recipients left.

## Error Handling

Error policy for this version:

- Individual recipient failures do not stop the overall batch.
- Failed recipients are recorded and visible in the campaign status screen.
- Remaining queued recipients continue on future runs.

Explicit choice:

- Do not stop the whole campaign after one or a few failures.

This is a product decision, not an accident. The operator's main need is continuity.

## Testing Strategy

Testing should focus on queue behavior, not only email delivery.

Priority scenarios:

- immediate mode still behaves exactly as before
- switching to auto-batch creates a campaign instead of one-shot sending
- recipients are deduplicated correctly
- only today's safe subset is scheduled initially
- remaining recipients stay queued
- later runs continue from the queued set
- recipients already marked `sent` are never resent
- recipient failures are recorded without stopping the rest of the batch
- campaign status numbers remain accurate

## Architecture Boundaries

To keep the change isolated and maintainable:

- reuse existing compose, preview, and delivery logic where possible
- add campaign orchestration as a new layer
- keep Gmail-specific batching policy separate from generic recipient validation
- keep campaign status display separate from compose UI

The implementation should avoid tangling batch orchestration into the current one-shot send path.

## Risks

### Product Risk

If the app hides too much automation, users may not trust it.

Mitigation:

- show today send count
- show remaining queued count
- show next automatic send time

### Technical Risk

If queue state and send state are mixed carelessly, duplicate sends become likely.

Mitigation:

- maintain explicit per-recipient campaign status
- treat `sent` as terminal for that campaign

### Scope Risk

There is a temptation to broaden support to all SMTP accounts.

Mitigation:

- keep this version Gmail personal only
- defer provider-generalization until the campaign layer proves useful

## Acceptance Criteria

- Existing immediate-send behavior remains unchanged.
- Auto-batch mode is selectable from the existing compose flow.
- First run shows total recipients, today send count, remaining queued count, next send time, and preview samples.
- Starting an auto-batch campaign creates persistent campaign and per-recipient state.
- The app sends only the planned subset for the day.
- Remaining recipients are preserved for later runs.
- Later runs continue without requiring daily manual reconfirmation.
- Failed recipients are visible and do not stop the rest of the campaign.
- Sent recipients are not resent within the same campaign.

## Implementation Handoff Notes

The next planning step should produce an implementation plan around these workstreams:

- campaign data model
- send-mode UI updates
- initial confirmation flow
- scheduler and worker behavior
- status page
- regression coverage for existing immediate send

This spec is intentionally narrow. It describes a safe extension to the current local mail sender, not a full campaign platform.
