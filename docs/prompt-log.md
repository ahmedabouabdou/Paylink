Prompt log 

1.Date: 23/11/2026 
  Author:Gina
  Stage: Requirements 
  Tool and model: Chat GPT 
  Prompt:
Hii chat i want you to generate for me  
at least 25 user stories with acceptance criteria written as given/when/then; 
at least 6 measurable non-functional requirements; priorities (Must,Should, Could);
2.5 Payment life cycle
Every payment is in exactly one state. Your design must allow only the transitions below
(this is the basis of your state diagram and State pattern).
Biller Service Protocol and format Behaviour you must handle
AquaCo Water bills SOAP-style XML over
HTT
Slower (2 to 4 seconds). Different
field names and error codes. Rejects
payments above the bill amount
TopUpNet Mobile top-
up
REST, JSON,
asynchronous
Replies "accepted" first, then calls
your callback URL minutes later with
"success" or "failed"
NetCo Internet bills Daily batch CSV file No live inquiry; PayLink uploads a file
of payments once per day and
receives a result file the next
morning
From Event To
Initiated Fraud checks pass and wallet has enough funds FundsHeld
Initiated Fraud check fails or funds are insufficient Rejected
FundsHeld Request sent to biller SentToBiller
SentToBiller Biller confirms Completed
SentToBiller Biller refuses Failed
SentToBiller No answer within the timeout Unknown
Unknown Biller later confirms (callback, retry or settlement
file)
Completed
Unknown Biller later refuses, or reconciliation finds no
payment
Failed
From Event To
Failed Hold released to the wallet Refunded
2.6 Business rules
These numbers are fixed so that every team solves the same problem. Put them in
configuration, not in code.
From Event To
Failed Hold released to the wallet Refunded
Rule Value
Daily payment limit 5,000 EGP for basic accounts, 30,000 EGP for
verified accounts
Minimum and maximum single
payment
5 EGP and 10,000 EGP
Fee for electricity and water Fixed 2.50 EGP
Fee for mobile top-up 1.5% of the amount, minimum 1 EGP
Fee for internet Tiered: 2 EGP up to 200 EGP, 4 EGP above
Promotion During a promotion period the fee is 0 for one
chosen biller (configurable start and end dates)
Agent commission 40% of the service fee, credited to the agent's
wallet when the payment completes
Velocity rule More than 5 payments in 60 seconds from one
account is blocked for 10 minutes
Biller timeout 10 seconds for live billers; after that the payment
becomes Unknown
Retries A payment in Unknown is re-queried up to 3 times
(after 1, 5 and 15 minutes) before it waits for
reconciliatio
Notification retry An SMS or email that fails is retried 3 times, then
marked undelivered
Rule Value
Rounding All money uses exact decimal types, never floating
point
# Situation Required outcome
1 The mobile app sends the same payment
twice because the network was slow
One payment, one charge; the second
request returns the first result
2 ElectroCo takes 12 seconds to answer Payment becomes Unknown, customer is
told it is being processed, money stays
held
3 AquaCo refuses with an error code Payment becomes Failed, hold is
released, customer gets an SMS with a
clear reason
4 Two payments from the same wallet
arrive at the same moment and the
balance covers only one
One succeeds, the other is Rejected; the
balance never goes negative
5 The SMS provider is down when a
payment completes
The payment still completes; the SMS is
retried and finally marked undelivered
6 TopUpNet calls the callback twice with
"success"
Payment completes once; the second
callback is ignored and logged
7 The nightly settlement file lists a
payment PayLink has as Faile
The difference is flagged in the
reconciliation report for support to
review
8 A new biller must be added Only a new integration and configuration
are added; existing modules are
unchanged
3. Requirements
3.1 Modules (minimum 6)
Each module has its own package or service, its own tests and a clear public interface.
3.2 Functional requirements (minimum 25 user stories)
Turn the list below into at least 25 user stories with acceptance criteria in Phase 1. You
may add more; you may not remove the ones marked must.
Module Responsibility
Accounts and Wallet Customers, agents, verification levels, wallets,
ledger entries, holds, top-ups, refunds
Biller Catalog Billers, services, required input fields (meter
number, phone number), min and max amounts,
active or disabled
Payment Processing Payment life cycle, idempotency, orchestration of
the steps in section 2.2
Biller Integration One adapter per biller that hides its protocol;
timeout, retry and callback handling
Fees and Commissions Fee calculation (fixed, percentage, tiered,
promotion) and agent commission
Notifications SMS, email and push messages with retry; message
templates
Fraud Checks (extra) Daily limit, velocity and blocked-account checks as
a chain of rules
Reconciliation (extra) Nightly comparison with settlement files and a
difference report
ID Requirement Priority
FR-1 A customer can register and has a basic
verification level
Must
ID Requirement Priority
FR-2 A customer can be upgraded to verified, which
raises limits
Should
FR-3 A customer can view wallet balance (available and
held) and transaction history
Must
FR-4 A customer can top up the wallet (simulated card
or agent cash)
Must
FR-5 Every balance change creates a ledger entry;
balances are computed from the ledger
Must
FR-6 An admin can add, edit and disable billers and
services
Must
FR-7 A customer can see the list of billers and the input
fields each requires
Must
FR-8 A customer can run a bill inquiry and see the
amount, fee and total before paying
Must
FR-9 A customer can pay a bill from the wallet Must
FR-10 A repeated request with the same idempotency
key returns the original result
Must
FR-11 A payment follows the life cycle in section 2.5 and
no other transitions
Must
FR-12 Funds are held before the biller is called and
released if the payment fails
Must
FR-13 A payment that times out becomes Unknown and
is re-queried by the retry rules
Must
FR-14 The system accepts asynchronous callbacks from
TopUpNet and ignores duplicates
Must
FR-15 The system supports at least 3 billers with
different formats (ElectroCo, AquaCo, TopUpNet);
NetCo batch is optional
Must
FR-16 Fees follow the rules in section 2.6, including the
promotion period
Must
ID Requirement Priority
FR-17 An agent can pay on behalf of a customer and
earns commission
Should
FR-18 Payments above the single-payment limit or the
daily limit are rejected with a clear reason
Must
FR-19 More than 5 payments in 60 seconds blocks the
account for 10 minutes
Should
FR-20 A support employee can search a payment by
reference and see its full history
Must
FR-21 A support employee can block and unblock an
account
Should
FR-22 A customer receives an SMS and a push message
on completion and on failure
Must
FR-23 Failed notifications are retried 3 times then marked
undelivered
Should
FR-24 An admin can edit fee and limit values without
redeploying
Should
FR-25 Every money movement and admin action is
written to an audit log
Must
FR-26 The system produces a daily reconciliation report
from a settlement file
Should
FR-27 A customer can request a refund of a completed
payment; support approves it
Could
FR-28 An admin can view daily totals: payments, fees
earned, commissions paid, failures per biller
Could
3.3 Non-functional requirements
Choose and measure at least 6 in Phase 1. The following are the expected ones; your tests
or reports must show the number.
Quality Target
Correctness Zero double charges and zero negative balances in
the concurrency and duplicate tests
Performance 100 payments per second sustained for 1 minute
against the mock billers
Resilience A biller outage does not stop payments to other
billers
Modifiability Adding a biller touches only the Biller Integration
module and configuration
Auditability 100% of money movements have an audit record
with who, when and why
Testability At least 70% line coverage on domain logic,
measured in CI if you have any questions before you generate the answer ask me please make the questions a choose question 
  Summary of answer:1. Functional Requirements (User Stories)
Generated 28 user stories, each corresponding to one functional requirement (FR-1 to FR-28), with one acceptance criterion written in the Given/When/Then format.

The user stories were organized according to three priority levels:
- Must Have (19): Essential features, including customer registration, wallet management, bill inquiry, bill payments, payment lifecycle, biller integration, fee calculation, payment limits, notifications, and audit logging.
- Should Have (7): Additional features, including customer verification upgrades, agent payments and commissions, fraud detection, account blocking, notification retries, configuration management, and reconciliation reports.
- Could Have (2): Optional features, including customer refund requests and an administrator dashboard for daily payment statistics.
The user stories were assigned to the five defined PAYLINK stakeholder groups: Customers, Agents, Billers, PAYLINK Administrators, and External Services.
2. Non-Functional Requirements (NFRs)
Generated 10 measurable non-functional requirements, each containing a description, measurable target, verification method, and priority.

The requirements cover:
1. Correctness: Zero duplicate charges and negative wallet balances.
2. Performance: At least 100 payments per second for one minute.
3. Resilience: One biller's outage must not stop payments to other billers.
4. Modifiability: Adding a new biller should only require changes to the Biller Integration module and configuration.
5. Auditability: 100% of money movements and administrative actions must have audit records.
6. Testability: At least 70% domain logic line coverage.
7. Security: Unauthorized access to protected functions must be rejected.
8. Availability: At least 99.5% monthly availability.
9. Data Integrity: 100% of completed payments must have consistent ledger records.
10. Notification Reliability: Failed notifications are retried three times before being marked Undelivered.
NFR Priorities:
- Must: 6 requirements.
- Should: 4 requirements.
- Could: 0 requirements.
  Verdict (accepted, fixed, rejected) and why: Fixed because at first i gave the AI the FR-Quality targets- payment lifecycle and state- Business rules-Hard cases-Modules so the AI generated the result with different stakeholders.

2.Date: 23/11/2026 
  Author: Abouadbou
  Stage: Design
  Tool and model: Claude and plant UML
  Prompt:
  Actors:
- Primary (left): Customer, Agent (Agent --|> Customer), Support Employee,
  PayLink Administrator (Administrator --|> Support Employee)
- External/system (right): Billers (ElectroCo, AquaCo, TopUpNet), Bank / Card Gateway
  (simulated), SMS & Push Provider, Scheduler (timer for retries)

Use cases 
[US-01] Register Account; [US-20] Upgrade to Verified; [US-02] View Wallet & History;
[US-03] Top Up Wallet; [US-06] View Billers & Input Fields; [US-07] Inquire Bill;
[US-08] Pay Bill; [US-15] Calculate Fee; [US-16, US-22] Run Fraud Checks;
[US-11] Hold Funds; [US-14] Send Payment to Biller; [US-18] Send Notification;
[US-09] Handle Idempotent Repeat; [US-12] Handle Biller Timeout (Unknown);
[US-11] Release Hold & Refund Failed Payment; [US-21] Pay on Behalf of Customer;
[US-12, US-13] Resolve Unknown Payment (retry or callback); [US-24] Request Refund;
[US-24] Approve Refund; [US-17] Search Payment; [US-23] Block / Unblock Account;
[US-05] Manage Billers; [US-25] View Daily Statistics.
Produce PlantUML use-case diagram.
CONSTRAINTS
- One system boundary "PayLink System"; use "left to right direction".
- include only from Pay Bill to: Run Fraud Checks, Hold Funds, Send Payment to
  Biller, Send Notification. Inquire Bill includes Calculate Fee.
- extend (arrow from extending use case to base) only for: Handle Idempotent Repeat,
  Handle Biller Timeout, Release Hold & Refund Failed Payment, Pay on Behalf of
  Customer, all extending Pay Bill.
- Group use cases with PlantUML "package" blocks (Accounts & Wallet, Payments,
  Refunds, Administration) so related items sit together.
- Each use case connects to at most one primary actor, and each external actor connects
  to at most two use cases.
- Do not add use cases beyond the list above.
  Summary of answer:Simplified diagram with 23 use cases, 4 packages, and ledger and audit as a note
Copy this code directly into PlantUML
  Verdict (accepted, fixed, rejected) and why: Fixed at first AI generated a very complicated not clear diagram then i asked for a more simple clear diagram with only the stakeholders i have in my system and clear correct include and extend placement 

3.Date: 23/11/2026 
  Author:Abouabdou
  Stage: Design 
  Tool and model: Claude and Plant UML 
  Prompt:Payment flow:
1. Login and limits are checked.
2. Bill inquiry shows the bill amount; PayLink adds its service fee and shows the total.
3. A repeated request with the same idempotency key returns the original result and
   never creates a second payment.
4. Fraud checks run: single and daily limit, velocity (more than 5 payments in 60 s),
   blocked account. Any failure makes the payment Rejected.
5. The total is held: moved from available balance to held balance using ledger
   entries. Insufficient funds make the payment Rejected. The hold must be atomic so
   two simultaneous payments cannot both use the same money.
6. The payment is sent to the biller with a 10-second timeout.
7. Outcomes:
   - Biller confirms: payment Completed, hold becomes a final charge, fee income is
     credited, and if an agent made the payment the agent gets 40% of the fee. SMS and
     push are sent.
   - Biller refuses: payment Failed, then the separate flow "Refund a Failed Payment"
     runs.
   - No answer within 10 s: payment Unknown, funds stay held, retries are scheduled
     after 1, 5 and 15 minutes.
Payment states: Initiated, FundsHeld, SentToBiller, Completed, Rejected, Failed,
Unknown, Refunded. Every money movement is written to an audit log.
Produce ONE PlantUML sequence diagram for Pay Bill.
CONSTRAINTS
- Participants, in this order: Customer (actor), PayLink API, Payment Service,
  Fee Calculator, Fraud Checker, Wallet Service, Biller Adapter, Biller (external,
  system), Notification Service, Audit Log.
- Use alt/else blocks for: repeated idempotency key; fraud violation; insufficient
  funds; biller confirms; biller refuses; biller timeout.
- Order matters: fee, then fraud checks, then hold. Never hold before fraud checks pass.
- Show state changes as self-messages such as "[Initiated -> FundsHeld]".
- Show the agent commission as an opt block.
- In the "biller refuses" branch do not draw refund steps. Use "ref over" with the exact
  title "Refund a Failed Payment".
- Do not add participants beyond the list. 
  Summary of answer:Sequence diagram with idempotency, rejection, confirm, refuse and timeout branches
  Verdict (accepted, fixed, rejected) and why: Accepted 

4.Date: 23/11/2026 
  Author:Gina
  Stage: Design 
  Tool and model: Claude and Plant UML
  Prompt:
- A payment becomes Failed when the biller refuses, or when an Unknown payment is later
  refused (callback, retry or settlement file), or when reconciliation finds no
  payment at the biller.
- Failed -> Refunded happens when the hold is released to the wallet.
- A payment in Unknown is NEVER refunded automatically. Money is only returned once the
  system is sure the biller did not receive it.
- Balances are never overwritten. Releasing a hold creates two ledger entries: one that
  reduces the HELD amount and one that increases the AVAILABLE amount.
- Every money movement is written to the audit log (who, when, why).
- The customer gets an SMS and a push message with a clear reason. If the SMS provider
  is down, the SMS is retried 3 times and then marked UNDELIVERED. The refund still
  stands.
- Completed, Rejected and Refunded are final states and accept no further events.

Produce PlantUML sequence diagram for "Refund a Failed Payment".
CONSTRAINTS
- Participants, in this order: Biller (external, system), Biller Adapter,
  Payment Service, Wallet Service, Ledger, Audit Log, Notification Service,
  SMS Provider (external, system), Customer (actor)
- Start with a note: the trigger can be a synchronous refusal, a callback, a retry
  result or a reconciliation difference.
- The guard must run BEFORE the Failed transition. Use one alt with three branches:
  1.result is a definitive refusal and the payment is SentToBiller or Unknown: go to
  Failed, then Refunded; 2. payment is Unknown and there is no definitive answer: do
  nothing, wait; 3. payment is already in a final state: ignore and log.
- Show both ledger entries and the states [-> Failed] and [Failed -> Refunded].
- Show push once and the SMS retry as a loop (max 3), then the UNDELIVERED outcome.
- Do not add participants beyond the list. 
  Summary of answer:Sequence diagram with Failed, Refunded, two ledger entries, and SMS retry
  Verdict (accepted, fixed, rejected) and why: Accepted 

5.Date: 23/11/2026 
  Author: Youssef
  Stage: CI/CD
  Tool and model:Claude
  Prompt:Act as a senior Software engineer, i want to create a repository on github with Docker and CI foundation. tell me step by step what to do 
  Summary of answer: created a repository with docker files 
  Verdict (accepted, fixed, rejected) and why:accepted 

6. Date: 23/11/2026 
  Author: Youssef
  Stage: Design 
  Tool and model:Claude and Plant UML 
  Prompt:Act as a senior Software engineer, i want you to help me generate an ER diagram code so i can paste it in Plant UML according to the following information Organize the tables into these six main sections
Accounts & Wallet
Biller Catalog
Fees & Configuration
Payment Processing
Reconciliation
Notifications & Audit
For each table, include its columns, data types, primary keys (PK), foreign keys (FK), and unique constraints (UK).
Make sure to include all the relationships between the tables using Crow's Foot notation, showing whether each relationship is one-to-one or one-to-many.
I also want the diagram to look clean and professional
Arrange the sections neatly to avoid overlapping lines.
Keep the entities and relationships easy to read.
  Summary of answer: created an ER diagram  
  Verdict (accepted, fixed, rejected) and why:accepted


---

# Phase 2

Entries 7 to 16 are one working session on 18 December 2026. One long instruction (entry 7) started it, and Claude Code then
worked by itself. "Task" is the step that Claude Code took under that instruction, not a separate prompt. Claude Code wrote
these entries from what happened in the session.

The three of us wrote the instruction together. The session ran on Abouabdou's computer, so its commits are under that account.

**Missing prompts.** Between 11 and 18 December we also used AI for other parts of Phase 2, including patterns 1 to 3. We did
not save those prompts, so they are not in this log and not in its numbers. We did not write new ones in their place.

Entries 17 to 19 are later requests on the same day.

7.Date: 18/12/2026
  Author: Abouabdou, Gina and Youssef (together)
  Stage: Analysis and planning
  Tool and model: Claude Code, Claude Opus 5.5
  Prompt (shortened): Role: senior software engineer, technical lead and autonomous coding agent. Context: the brief (PDF), the
  project ZIP and the GitHub repository. Task: analyse first, write a tracking document, then implement, test and commit each
  milestone until all of Phase 2 is complete. Constraints: preserve Phase 1, never overwrite newer work with the ZIP, work on
  a feature branch, never force push, never touch main, no unnecessary dependencies, never claim what was not verified, never
  weaken a test. Output: a requirement table, working commits and a final report.
  Summary of answer: a table of every requirement with its real state, and 9 bugs in the existing code. The most serious: a
  payment could be sent to the biller twice, because a failed claim was never noticed.
  Verdict: accepted. Each bug was then shown in the code or by a test before it was fixed.

8.Date: 18/12/2026
  Author: Abouabdou, Gina and Youssef (together)
  Stage: Refactoring, design patterns
  Tool and model: Claude Code, Claude Opus 5.5
  Task: complete the five patterns.
  Summary of answer: State, Observer and Command.
  Verdict: State and Observer accepted. Command rejected: the jobs are already rows in a table, so command objects would add a
  layer and no behaviour. Adapter, Strategy and Chain of Responsibility were already there.

9.Date: 18/12/2026
  Author: Abouabdou, Gina and Youssef (together)
  Stage: Testing
  Tool and model: Claude Code, Claude Opus 5.5
  Task: test the 8 hard cases against a real database.
  Summary of answer: an integration suite that recreates a database, with the usual ports 5432 and 5672 as defaults.
  Verdict: fixed. The defaults were dangerous. One run without settings reached the PayLink stack that was already running on
  the laptop and created a test database and a queue there. No PayLink data was changed, and both were removed. The suite now
  has its own containers on other ports.

10.Date: 18/12/2026
  Author: Abouabdou, Gina and Youssef (together)
  Stage: Testing
  Tool and model: Claude Code, Claude Opus 5.5
  Task: test that a payment survives a crash and a lost callback.
  Summary of answer: one test for both, with the expected balances.
  Verdict: fixed. The expected balance was calculated wrongly, and the "crash" was not a crash. It became two tests, and one of
  them really stops the payment between the hold and the biller.

11.Date: 18/12/2026
  Author: Abouabdou, Gina and Youssef (together)
  Stage: Testing, CI
  Tool and model: Claude Code, Claude Opus 5.5
  Task: one coverage report for unit and integration tests.
  Summary of answer: run both as projects of one Jest process.
  Verdict: fixed. The settings of the integration tests leaked into the unit tests and broke 7 of them. The settings now
  stay inside the integration setup. The unit tests were not changed. Later the pipeline failed with no failing test:
  a wrong path had left the unit tests out of the report. It was corrected, and the 70% limit was kept.

12.Date: 18/12/2026
  Author: Abouabdou, Gina and Youssef (together)
  Stage: Architecture, Docker
  Tool and model: Claude Code, Claude Opus 5.5
  Task: run Notifications and Reconciliation as a second process.
  Summary of answer: worker modules next to the API modules, in the same files.
  Verdict: fixed. All tests passed, but the container did not start: the files also loaded the login module, which needs the JWT
  secret. Giving the worker the secret was the quick solution and was rejected. The files were split.

13.Date: 18/12/2026
  Author: Abouabdou, Gina and Youssef (together)
  Stage: Performance
  Tool and model: Claude Code, Claude Opus 5.5
  Task: 100 payments per second for one minute.
  Summary of answer: a larger connection pool and a faster outbox, with one API process.
  Verdict: fixed. The load test failed: 1,126 failed requests and a median of 22 seconds. A CPU profile showed one busy
  JavaScript thread. With four API processes the same test passed: 0 failed requests and a median of 0.13 seconds.

14.Date: 18/12/2026
  Author: Abouabdou, Gina and Youssef (together)
  Stage: Docker
  Tool and model: Claude Code, Claude Opus 5.5
  Task: add the worker to docker-compose.yml.
  Summary of answer: a script that replaced a part of the file.
  Verdict: fixed. It matched the wrong line and left half of the old text, so the file was not valid YAML. "docker compose
  config" found it before the commit.

15.Date: 18/12/2026
  Author: Abouabdou, Gina and Youssef (together)
  Stage: Deployment
  Tool and model: Claude Code, Claude Opus 5.5
  Task: local deployment with a health check and rollback.
  Summary of answer: scripts/deploy.mjs, which tags images by commit and returns to the previous version.
  Verdict: accepted after a test with a version that was broken on purpose. It was refused and the previous version came back.

16.Date: 18/12/2026
  Author: Abouabdou, Gina and Youssef (together)
  Stage: Reconciliation
  Tool and model: Claude Code, Claude Opus 5.5
  Task: hard case 7 and the end of Unknown payments, test first.
  Summary of answer: 6 failing tests, then the code. Unknown payments are completed or refunded from the settlement file, and
  differences wait for support.
  Verdict: accepted. The tests also showed that hard case 7 could never have worked before: the status text was longer than its
  database column.

17.Date: 18/12/2026
  Author: Abouabdou
  Stage: User interface
  Tool and model: Claude Code, Claude Opus 5.5
  Prompt: can you do ui
  Summary of answer: one web page without a framework, served by the API, for customers, agents, support and administrators.
  Verdict: fixed. The first version removed spaces from passwords, and showed a refused payment in green. Both were corrected
  after trying the page in a browser.

18.Date: 18/12/2026
  Author: Abouabdou
  Stage: CI, debugging
  Tool and model: Claude Code, Claude Opus 5.5
  Prompt: a screenshot of the failed pipeline, and the log of the deploy job.
  Summary of answer: first "a test is unreliable", then "the coverage report does not count the unit tests".
  Verdict: fixed. The coverage mistake was real, but the pipeline still failed after that correction. Repeating the pipeline on
  Linux showed the cause: an error of the RabbitMQ connection that nobody handled. The deploy step also failed, because Windows
  blocks PowerShell script files. It now uses cmd. Last, RabbitMQ sometimes did not start. The AI first blamed the ports, which
  was wrong. Its own health check had locked RabbitMQ out of a file: 8 of 8 starts failed with it, and 0 of 8 without it.

19.Date: 18/12/2026
  Author: Abouabdou asked for the review. Claude Code wrote this prompt and ran it in a separate session.
  Stage: Design patterns, review
  Tool and model: Claude Code, Claude Opus 5.5
  Prompt (shortened): Role: senior TypeScript reviewer with experience in payment systems. Context: three patterns written
  earlier with an AI whose prompts were not saved: Adapter with Factory, Strategy, Chain of Responsibility. Task: for each, say
  whether it solves a real problem here, and name the one most valuable refactoring with a short sketch, or say that none is
  worth it. Constraints: change no file, keep the behaviour, add no layer without behaviour, support every claim with file and
  line. Output: verdict, refactoring and its risk, then any real bug.
  Summary of answer: all three are justified. Two small refactorings, none for Strategy, and one bug: the payment limits are
  repeated as fixed numbers in two places.
  Verdict: rejected in part. The adapter refactoring was accepted. The one for the fraud chain waits for a test. The bug was
  confirmed by reading the code, and is listed in the report instead of being changed hours before the deadline.

## Numbers

| | Entries | Accepted | Fixed | Rejected in part |
|---|---|---|---|---|
| Phase 1 (1 to 6) | 6 | 4 | 2 | 0 |
| Phase 2 (7 to 19) | 13 | 3 | 8 | 2 |
| Total | 19 | 7 | 10 | 2 |
