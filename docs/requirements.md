A. Problem summary:
Millions of customers pay bills (electricity, water, mobile top-up,  ....) every month 
Customers don't want to waste time waiting in queues to pay the bills. They want a fast, secure , more convenient way to pay 

Solution --> PAYLINK
PAYLINK:A Digital bill-payment wallet backend system

PAYLINK aims to provide a reliable system that allow users to pay bills, manage their accounts and view their payment history.

PAYLINK responsibilities:
1.Integrate with billers 
2.Follows specific business rules like (Daily payment limit, Minimum and maximum single
payment , Agent commission,.....) 
3.Handles exceptional cases like (sending the same payment twice, A new biller added, ....)
4.Maintains accurate wallet balances
5.Handles payment confirmation,refunds,notifications
6.Record and track transactions safely 

Users can:
1. Register/log in 
2. Manage their account 
3. View their wallet
4. View available billers and inquire about their bills 
5. Pay bills using digital wallets 



B. Stakeholders:
1. Customers(end users)
2. Agents(small shops with a PAYLINK terminal). 
3. Billers(Provide bill information)
4. PAYLINK administrators
5. External services
   5.1. payment services(bank,...)


C. User stories 
ID	FR	User Story
US-01	FR-1	As a customer, I want to register a PAYLINK account with basic verification so that I can access payment services.
US-02	FR-3	As a customer, I want to view my available wallet balance, held balance, and transaction history so that I can monitor my money.
US-03	FR-4	As a customer, I want to add money to my wallet using a simulated bank card or agent cash so that I can make payments.
US-04	FR-5	As PAYLINK, I want every wallet balance change to create a ledger entry so that all balances can be calculated accurately.
US-05	FR-6	As a PAYLINK administrator, I want to add, edit, and disable billers and services so that I can manage available payment services.
US-06	FR-7	As a customer, I want to view available billers and their required information fields so that I can provide the correct details before making a payment.
US-07	FR-8	As a customer, I want to inquire about my bill and see its amount, fee, and total so that I know how much I need to pay.
US-08	FR-9	As a customer, I want to pay my bills using my PAYLINK wallet so that I can complete payments easily.
US-09	FR-10	As a customer, I want repeated payment requests with the same idempotency key to return the original result so that I am not charged twice.
US-10	FR-11	As PAYLINK, I want every payment to follow the defined payment lifecycle so that invalid payment state transitions are prevented.
US-11	FR-12	As PAYLINK, I want to hold the required funds before contacting the biller and release them if payment fails so that customer funds are protected.
US-12	FR-13	As PAYLINK, I want timed-out payments to become Unknown and be re-queried according to the retry schedule so that their final status can be determined.
US-13	FR-14	As a biller, I want to send asynchronous payment callbacks to PAYLINK so that payment results can be updated automatically.
US-14	FR-15	As a customer, I want to pay through ElectroCo, AquaCo, and TopUpNet so that I can access different biller services through one platform.
US-15	FR-16	As a customer, I want service fees to be calculated according to PAYLINK's configured fee rules and promotions so that I pay the correct amount.
US-16	FR-18	As a customer, I want payments exceeding my single-payment or daily limit to be rejected with a clear reason so that I understand the payment restrictions.
US-17	FR-20	As a PAYLINK administrator, I want to search for a payment using its reference and view its complete history so that I can investigate payment issues.
US-18	FR-22	As a customer, I want to receive SMS and push notifications when my payment succeeds or fails so that I know the result of my transaction.
US-19	FR-25	As PAYLINK, I want every money movement and administrative action to be recorded in an audit log so that all important activities can be tracked.

Acceptance Criteria – Must
US-01 – Customer Registration

Given that a person does not have an existing PAYLINK account, when they submit valid registration information, then PAYLINK creates an account with basic verification and an associated wallet.

US-02 – View Wallet Balance

Given that a customer is logged in, when they open their wallet, then PAYLINK displays their available balance, held balance, and transaction history.

US-03 – Wallet Top-Up

Given that a customer has a valid wallet, when they successfully add money through a simulated bank card or agent cash, then PAYLINK increases the wallet balance and records the transaction.

US-04 – Ledger Entries

Given that a wallet balance changes, when a top-up, payment, hold, or refund occurs, then PAYLINK creates a corresponding ledger entry and calculates the balance from ledger records.

US-05 – Manage Billers

Given that a PAYLINK administrator is authorized, when they add, edit, or disable a biller or service, then PAYLINK saves the changes and updates the biller catalog.

US-06 – View Biller Information

Given that a customer opens the biller catalog, when they select a biller, then PAYLINK displays the available services and required input fields.

US-07 – Bill Inquiry

Given that a customer enters valid biller information, when they request a bill inquiry, then PAYLINK displays the bill amount, applicable fee, and total payable amount.

US-08 – Pay a Bill

Given that a customer has sufficient available wallet funds and a valid bill, when they confirm the payment, then PAYLINK creates the payment and begins processing it through the defined lifecycle.

US-09 – Idempotent Payment Request

Given that a payment request has already been processed with a specific idempotency key, when the same request is submitted again using that key, then PAYLINK returns the original payment result without creating another payment or charge.

US-10 – Payment Lifecycle

Given that a payment exists in one of the defined states, when a payment event occurs, then PAYLINK allows only the transitions specified in the payment lifecycle and rejects all other transitions.

US-11 – Hold and Release Funds

Given that a customer starts a payment, when the payment passes fraud checks and has sufficient available funds, then PAYLINK holds the required amount before contacting the biller and releases the hold if the payment fails.

US-12 – Unknown Payment and Retries

Given that a live biller does not respond within 10 seconds, when the timeout occurs, then PAYLINK changes the payment status to Unknown, keeps the funds held, and schedules retries after 1, 5, and 15 minutes.

US-13 – Biller Callbacks

Given that a payment is waiting for a callback, when the biller sends a success or failure callback, then PAYLINK updates the payment status accordingly and ignores and logs duplicate callbacks.

US-14 – Multiple Biller Integrations

Given that PAYLINK supports ElectroCo, AquaCo, and TopUpNet, when a customer submits a payment to any of them, then PAYLINK communicates using the correct biller protocol and handles its response.

US-15 – Fee Calculation

Given that a customer requests a bill payment, when PAYLINK calculates the service fee, then it applies the configured fixed, percentage, tiered, or promotional fee rule for the selected biller.

US-16 – Payment Limits

Given that a customer requests a payment exceeding the single-payment limit or remaining daily limit, when PAYLINK validates the request, then it rejects the payment and displays a clear rejection reason.

US-17 – Payment Search

Given that a PAYLINK administrator is authorized, when they search using a valid payment reference, then PAYLINK displays the payment details, current status, and complete transaction history.

US-18 – Payment Notifications

Given that a customer's payment reaches Completed or Failed, when the payment status changes, then PAYLINK sends an SMS and push notification containing the payment result.

US-19 – Audit Logging

Given that a money movement or administrative action occurs, when the action is completed, then PAYLINK records the action with the responsible user, timestamp, and reason in the audit log.

4. Should Have Requirements
Should – 4 requirements
ID	FR	User Story
US-20	FR-2	As a customer, I want to upgrade my account to verified status so that I can benefit from higher payment limits.
US-21	FR-17	As an agent, I want to make payments on behalf of customers using my PAYLINK terminal so that I can provide payment services and earn commissions.
US-22	FR-19	As PAYLINK, I want to detect excessive payment activity and temporarily block accounts so that fraudulent transactions can be prevented.
US-23	FR-21	As a PAYLINK administrator, I want to block and unblock customer accounts so that suspicious or problematic accounts can be controlled.


Acceptance Criteria – Should
US-20 – Upgrade Customer Verification

Given that a customer has a basic account and provides valid verification information, when their verification is approved, then PAYLINK upgrades their account to verified and applies the higher payment limits.

US-21 – Agent Payments and Commission

Given that an agent is authorized and a customer has sufficient wallet funds, when the agent successfully completes a payment on behalf of the customer, then PAYLINK completes the payment and credits 40% of the service fee to the agent's wallet.

US-22 – Velocity Fraud Detection

Given that an account makes more than five payment requests within 60 seconds, when PAYLINK detects the sixth payment request, then it blocks the account for 10 minutes and prevents further payments during that period.

US-23 – Block and Unblock Accounts

Given that a PAYLINK administrator has the required permissions, when they block or unblock a customer account, then PAYLINK updates the account status and records the action in the audit log.

5. Could Have Requirements
Could – 2 requirements
ID	FR	User Story
US-24	FR-27	As a customer, I want to request a refund for a completed payment so that I can recover money when a payment problem occurs.
US-25	FR-28	As a PAYLINK administrator, I want to view daily payment statistics so that I can monitor the platform's financial performance.

Acceptance Criteria – Could
US-24 – Request a Refund

Given that a customer has a completed payment, when they submit a refund request and a PAYLINK administrator approves it, then PAYLINK refunds the payment amount to the customer's wallet and records the refund in the ledger.

US-25 – Daily Statistics Dashboard

Given that a PAYLINK administrator has access to the dashboard, when they request daily payment statistics, then PAYLINK displays the total number of payments, fees earned, commissions paid, and failures per biller for the selected day.

D. Non-functional Requirements 

NFR-01	Correctness	   Zero duplicate charges and zero negative wallet balances during duplicate-request and concurrent-payment tests.	                     ( Must )
NFR-02	Performance	   The system must process at least 100 payments per second continuously for 1 minute using mock billers.	                               Must
NFR-03	Resilience	   An outage of one biller must not interrupt payment processing for other available billers.	                                           Must
NFR-04	Modifiability	Adding a new biller must require changes only to the Biller Integration module and configuration, without modifying existing modules.	Should
NFR-05	Auditability	100% of money movements and administrative actions must have audit records containing who performed the action, when it happened, and why.	                                                                                                                                                         Must
NFR-06	Testability	   Automated tests must achieve at least 70% line coverage of domain logic, measured through the CI pipeline.	                            Should
NFR-07	Security	      100% of unauthorized attempts to access protected administrative functions must be rejected.	                                            Must
NFR-08	Availability	 The PAYLINK payment platform must achieve at least 99.5% monthly availability, excluding scheduled maintenance.	                     Should
NFR-09	Data Integrity	 100% of completed financial transactions must have consistent ledger entries, with no missing or duplicated financial records.	       Must
NFR-10	Notification Reliability	 Failed SMS and email notifications must be retried up to 3 times and then marked as Undelivered.	                        Should
E. Questions and decisions
1. What format would you prefer?
-  Simple and clear documentation (easy to understand and present).
2. How many user stories do you want?
-  I want each functional requirement to have one user story
3. How should I organize the user stories?
-  Grouped by priority (Must, Should, Could).
4. How detailed should the acceptance criteria be?
-  One Given/When/Then scenario per user story.
5. What should I include in the final document?
-  Only Phase 1 requirements (user stories and non-functional requirements).
lifecycle, functional requirements, and non-functional requirements.
6. How should I present non-functional requirements?
-  As detailed descriptions with measurable targets and testing methods.
7. What is a "day" for the daily limit?
-  The calendar day in the Africa/Cairo time zone.
8. When an agent pays for a customer, whose wallet is charged?
-  The customer's wallet; the agent receives the commission only.
9. Who searches payments and blocks accounts: the administrator or a support employee?
-  The support employee; the administrator can do it too, plus manage billers and view statistics.
10. Is a refund automatic or requested by the customer?
-  Both; failed payments are refunded automatically, and completed payments only after the customer requests it and support approves.





