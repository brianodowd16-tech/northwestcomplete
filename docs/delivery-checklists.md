# Plan setup checklists

> **DRAFT for Ibrahim to review.** Written from what each tier includes in `tiers.json`. Nothing here is final until Ibrahim has checked it. When you change a step, change it in `plan-setup.json` (`checklists`) as well: that copy is what the site uses to create the Odoo setup tasks, and `tests/billing-flow.sh` fails if the two differ.

How Ibrahim's team sets up a new service plan, the same way every time.

When a plan is paid, the site creates an Odoo project called "Setup: BUSINESS (TIER)" with one task per step, in this order:

1. **Every plan: start** steps
2. the **Core** steps
3. the steps each higher tier adds (Growth adds its own, Platinum adds Growth's and its own, and so on)
4. **Every plan: finish** steps

The client's setup questionnaire answers (contacts, approver, access, setup window, what we must not disrupt) arrive by email and are saved with the plan. Read them before the kick-off call.

Ground rules for every step:

- Never ask for or accept passwords by email or chat. We get our own named admin account in every system, or the client shares their screen.
- Test each stage with the client before it goes live, and get the approver's OK in writing (agreement 4.1).
- Anything the quote does not list is quoted separately before we start it (agreement 4, "Changes to the work").
- Anything touching personal data, payroll, CCTV or door access logs: Ibrahim reviews it for GDPR before it goes live.
- Write down what you build as you go. It goes into the client's documentation and the handover pack (agreement 4.3 and 5.3).

## Every plan: start (`start`)

1. Read the setup questionnaire and the audit report, and note the setup window and anything we must not disrupt
2. Kick-off call with the main contact and approver: confirm scope from the quote, stages, dates and how they approve each stage
3. Create our own named admin account in each system on the access list, with two-step sign-in; never use shared or client logins
4. Start the client's documentation: every system, what it is for, who holds admin, and our access

## Core (`core`)

1. Microsoft 365: match licences against active users and remove or reassign unused ones, with the client's OK
2. Microsoft 365: turn on two-step sign-in (MFA) for every user and block legacy sign-in
3. Microsoft 365: keep at least two global admins, one of them a break-glass account stored securely, and remove admin rights nobody needs
4. Email domain: set up SPF, DKIM and DMARC (start DMARC in report-only mode) and check with a public lookup tool
5. Computers: confirm automatic updates and Microsoft Defender (or equivalent) are on for every device, and list any device out of support
6. Backup: set up automatic backup of Microsoft 365 mail, OneDrive, SharePoint and Teams, and of other key business data, with a copy kept separately
7. Backup: run a test restore and record the result
8. Subscriptions: list every software subscription from 3 months of statements, with its owner, users and cost
9. Subscriptions: agree with the client what to cancel, downgrade or merge, then do it and record the monthly saving
10. Leavers: write the client's leavers checklist and remove access for anyone who has already left
11. Monitoring: set up alerts for failed backups, risky sign-ins and admin changes, sent to our support mailbox
12. Support: tell the client's staff how to ask us for help and add the client to our support rota

## Growth (`growth`)

1. Connection: agree with the client which system to connect first (bookings or tills into Xero), based on the audit findings
2. Connection: map the data (which figures go where, accounts, tax codes, payment methods, refunds and voids)
3. Connection: get Xero adviser access and admin or API access to the booking system or tills
4. Connection: build it and test with a week of real data, reconciling totals against the source
5. Connection: go live on an agreed date and run it alongside the manual process for one week, checking totals daily
6. Connection: switch off the manual re-typing once totals match, set up failure alerts, and document how it works and what to do if it stops
7. Dashboard: agree with the owner the few numbers they want to see live (for example sales, bookings and cash)
8. Dashboard: build it from the connected systems, share it only with named users, and check every figure against the source for one week

## Platinum (`platinum`)

1. CRM: agree the pipeline stages, fields and who uses it
2. CRM: set it up, then import and de-duplicate the existing customer and contact lists
3. CRM: send every enquiry source (website forms, email, social) into it, with an automatic acknowledgement and follow-up reminders
4. CRM: train the users and check after two weeks that enquiries are being logged
5. Payroll: map the current process (rota or timesheets, payroll software, accounts) and who does each step
6. Payroll: Ibrahim reviews access to payroll data for GDPR before anything is connected
7. Payroll: automate the rota or timesheet export into payroll, and the payroll journal into Xero
8. Payroll: run one payroll alongside the manual process and reconcile it before switching over
9. Connections: agree and rank the further connections, up to 3 in total including the Growth one
10. Connections: build each one with the same steps as the Growth connection (map, test, run alongside, switch over, alerts, document)
11. Monthly review: book a recurring monthly review with the approver
12. Monthly review: set up the one-page review (backups, security alerts, connection health, support requests, next improvements)

## Platinum Plus (`platinum-plus`)

1. Dedicated team: name the team members and their roles for this client, and share how to reach them
2. Sites: survey each site's internet, network kit, Wi-Fi, computers, tills and printers
3. Sites: bring every site up to the Core standard (updates, protection, backup, two-step sign-in)
4. Sites: separate guest and business Wi-Fi, change default admin passwords on network kit, and document each site
5. Door access: list doors, readers and the system in use, set up named admin accounts and remove shared logins
6. Door access: add door access removal to the leavers checklist, and set who can see entry logs (Ibrahim reviews for GDPR)
7. Cameras: list cameras and recorders, update firmware, set up named admin accounts and change default passwords
8. Cameras: set the recording retention period, check signage, and limit who can view footage (Ibrahim reviews for GDPR, including whether a DPIA is needed)
9. Custom software or ERP: write the scope with the client (what it does, who uses it, how we know it works) and get it agreed in writing
10. Custom software or ERP: build in stages, test each stage with the client and get the approver's OK before it goes live
11. Custom software or ERP: move the data across, run alongside the old way until it matches, then switch over and document it

## Every plan: finish (`finish`)

1. Handover pack: finish the client's documentation (systems, admins, backups, connections, how to get support) and share it with the main contact
2. Sign-off: walk the approver through everything now live and record their approval
3. Move the client from setup to monthly running: confirm monitoring, backups and support are in place and close this project
