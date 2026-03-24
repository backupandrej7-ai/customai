# Example Natural-Language Rules

These examples match the current Phase 4 seed data and the structured rule behavior already implemented in the backend.

1. `Put all invoices above 300 euros into Finance/HighValue and mark for approval.`
2. `If a PDF mentions expiration date within the next 45 days, add label Contracts/Urgent.`
3. `If the sender is a VIP client and tone is negative, escalate to me.`
4. `If an attachment is an Excel file with overdue dates, summarize the overdue rows.`
5. `When someone asks about shipping batteries, search our compliance PDFs and draft a reply citing the relevant rule.`
6. `If the customer asks for a quote, use the pricing spreadsheet and create a draft response.`
7. `If customs restrictions are mentioned, search our uploaded SOPs and compliance docs before preparing a draft.`
8. `If a contract renewal date is within 30 days, notify legal and apply Contracts/Urgent.`
9. `If an email contains invoice and approval language, route it to Finance/Review and request human confirmation.`
10. `If a VIP client complains about delays, escalate and create a high-priority task.`
