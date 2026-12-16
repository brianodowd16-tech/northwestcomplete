# Systems audit playbook

How Brían and Ibrahim deliver the €1,000 systems audit in one remote day, the same way every time.

Target: one auditor delivers 5 audits a week. That means about 2 hours of preparation, one 6-hour audit day, and 2 hours to write up and present. Keep to the time blocks. If something needs more time, note it as a step in the action plan rather than solving it on the day.

Tool: `https://northwestcomplete.com/api/audit-report.php?key=ADMIN_KEY` lists every paid audit, shows the client's questionnaire, holds your findings and produces the client report.

## The weekly rhythm

| Day | Morning | Afternoon |
| --- | --- | --- |
| Monday | Audit A | Write up A |
| Tuesday | Audit B | Write up B, findings call A |
| Wednesday | Audit C | Write up C, findings call B |
| Thursday | Audit D | Write up D, findings call C |
| Friday | Audit E | Write up E, findings call D. Prepare next week's five |

Findings call for E goes on the next Monday. Book each findings call when you book the audit day, so nothing waits.

## Before the audit (about 2 hours, spread over the week before)

### As soon as the payment lands

1. Open the audit in the tool. Check the order details and the client's notes.
2. Confirm the audit date and the findings call date by email, with both times in the client's time zone.
3. Send the questionnaire link if it has not been filled in.
4. Send the access request below.

### Access request (copy, fill in, send)

> To make the most of the audit day, please have the following ready. We only ever ask for read-only access, and we remove it when the audit is finished.
>
> 1. A read-only or "viewer" login for your accounting software, or be ready to share your screen.
> 2. A list of every software subscription you pay for. Your bank or card statement for the last 3 months is the quickest way.
> 3. Someone who can share their screen on the admin pages of your email, website and main business software.
> 4. If you have a server, router or network box on site: a photo of it and of its labels.
> 5. 30 minutes with one or two staff who use the systems every day.

Never ask for passwords by email or chat. If a login is needed, the client creates a separate user for us, or shares their screen.

### Day before

- Read the questionnaire answers in the tool. Write a one-line hunch for each area in your notes: what you expect to find.
- Chase anything missing from the access request. If the questionnaire is still empty, plan to cover it in the first 30 minutes.
- Set up a blank notes file with the six area headings. Fill the auditor name and date in the tool.

## On the day (6 hours, remote)

Use one video call link for the whole day. Record screenshots as you go, named by area, for example `security-01.png`. Fill in the tool at the end of each block, not at the end of the day.

| Time | Block |
| --- | --- |
| 09:00 to 09:30 | Kick-off with the owner |
| 09:30 to 10:30 | Software and subscriptions |
| 10:30 to 11:30 | How systems share information |
| 11:30 to 12:00 | Staff walk-through |
| 12:00 to 12:30 | Break |
| 12:30 to 13:30 | Equipment and network |
| 13:30 to 14:15 | Security |
| 14:15 to 14:45 | Backup and recovery |
| 14:45 to 15:15 | Costs |
| 15:15 to 15:30 | Wrap-up with the owner |

### Kick-off (30 minutes)

- What does the business do, how many people, how many sites?
- What are the three things that annoy you most about your systems?
- What would you fix first if money were no object?
- Confirm who you will speak to and when today.

### Software and subscriptions (60 minutes)

- [ ] List every tool: name, what it is for, who uses it, monthly cost, renewal date.
- [ ] Match the list against 3 months of bank or card statements. Find forgotten subscriptions.
- [ ] Count paid seats against active users. Note unused seats.
- [ ] Find tools that do the same job.
- [ ] Note tools that are out of support, unpatched or no longer used.
- [ ] Note who owns each account. Flag any held in a former staff member's name.

### How systems share information (60 minutes)

- [ ] Draw the flow: enquiry or booking, sale, invoice, payment, accounts, reporting.
- [ ] Mark every point where someone types the same data twice, exports to a spreadsheet, or copies between screens.
- [ ] Ask how long each manual step takes per week. This is the main source of "hours lost a month".
- [ ] Note which tools have a built-in connection that is not switched on.
- [ ] Note where the "one true" customer list lives, if anywhere.

### Staff walk-through (30 minutes)

- [ ] Watch one or two staff do a normal task end to end.
- [ ] Ask: what slows you down, what do you work around, what do you do twice?
- [ ] Note anything that contradicts what the owner said.

### Equipment and network (60 minutes)

- [ ] List computers, tablets, tills, printers and card terminals: age, operating system, still getting updates?
- [ ] Internet: provider, speed test result, any backup connection.
- [ ] Wi-Fi: is the guest network separate from the business network? Is the password shared widely or never changed?
- [ ] Router and network kit: age, who manages it, default admin password changed?
- [ ] Anything on its last legs, or a single point of failure that would stop trading.

### Security (45 minutes)

- [ ] Two-step login on email, accounting, banking and the main business software.
- [ ] Who has admin rights. Is it more people than needed?
- [ ] Former staff: are their accounts closed everywhere?
- [ ] Shared logins and where passwords are kept. Is there a password manager?
- [ ] Updates switched on for computers and phones. Antivirus or built-in protection on.
- [ ] Email: is the domain set up against spoofing (SPF, DKIM and DMARC)? Check with a public lookup tool.
- [ ] Personal data: where customer data sits and who can see it. Note GDPR concerns for Ibrahim to review.

### Backup and recovery (30 minutes)

- [ ] What is backed up: email, files, accounts, the main business software, website.
- [ ] Where it goes, how often, and whether a copy is kept away from the main system.
- [ ] When a restore was last tested. If never, mark the area urgent.
- [ ] How long the business could run if the main system went down today.

### Costs (30 minutes)

- [ ] Total monthly spend on software, hardware, support and internet.
- [ ] Savings from the unused seats, duplicates and forgotten subscriptions found earlier.
- [ ] Cost of time lost to manual work: hours a month times a fair hourly cost the owner agrees.

Only put a figure in "hours lost" or "€ lost" when you can explain how you got it. Leave it blank otherwise.

### Wrap-up (15 minutes)

- Tell the owner the two or three headlines. No prices yet.
- Confirm the findings call date and time.
- Confirm when read-only access will be removed, and remove ours after the findings call.

## After the audit (2 hours, same afternoon)

### Write the report in the tool (75 minutes)

1. For each of the six areas: set the status, write the findings in plain English, add hours or euros lost a month if you can back them up.
   - **Good**: works, low risk, nothing to do now.
   - **Needs attention**: costs time or money, or carries a moderate risk.
   - **Urgent**: could stop the business trading or lose data. Fix within weeks.
2. Write the action plan, highest priority first. Urgent items go first, then the quickest wins. For each step: what we do, why it matters, a fixed price in euros, and a timeline. Use the current Northwest Complete price list. If a step cannot be priced yet, leave the price blank and it shows as "To confirm".
3. Write the summary: three to five sentences. The overall picture, the biggest risk, the quickest win.
4. Read the client report view top to bottom. Check names, spelling and every number. Short sentences, no jargon.
5. Set it to "Final, ready to send" and save.
6. Ibrahim reviews every security and GDPR finding before it goes out, when Brían ran the audit.

### Findings call (45 minutes)

| Minutes | What |
| --- | --- |
| 0 to 5 | Thank them. Say what you will cover. |
| 5 to 20 | Walk through the summary and the urgent and needs-attention areas. Share the report on screen. |
| 20 to 35 | Walk through the action plan and prices. Ask which steps matter most to them. |
| 35 to 40 | Agree what happens next: which steps, start date. |
| 40 to 45 | Ask for referrals (below). |

### Send the PDF (same day as the call)

1. Open the client report and choose "Print or save as PDF". Paper size A4, margins default, background graphics on.
2. Name the file `Northwest Complete audit report - BUSINESS - REF.pdf`.
3. Email it with a short note: thanks, the steps they chose, the start date, and that the report is theirs to keep whether or not they work with us.

### Propose the fixed-price plan

- Send a quote for the steps they chose, matching the prices in the report exactly.
- If they have not decided, follow up after 3 working days, then after 10. Then stop.

### Ask for two referrals

At the end of the findings call, and again in the PDF email:

> If this was useful, who are two other business owners you know who would want the same? I'm happy to send them a note, or you can forward them this link: https://northwestcomplete.com/book-audit.html

Log any names in Odoo as leads with the referrer in the notes.

## Checklist per audit

- [ ] Date and findings call booked, in the client's time zone
- [ ] Questionnaire received
- [ ] Access request sent and answered
- [ ] Day-before review done
- [ ] Audit day done, all six areas filled in
- [ ] Report final, Ibrahim review done for security and GDPR
- [ ] Findings call held
- [ ] PDF sent
- [ ] Quote sent for chosen steps
- [ ] Two referrals asked for
- [ ] Our access removed
