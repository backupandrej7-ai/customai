export interface DemoScenario {
  id: string;
  title: string;
  goal: string;
  sampleEmail: {
    from: string;
    to: string[];
    subject: string;
    bodyText: string;
    labels?: string[];
    attachments: Array<{
      filename: string;
      mimeType: string;
      extractedText?: string;
    }>;
  };
  expected: {
    intent: string;
    matchedRuleName: string;
    expectedActions: string[];
    notes: string[];
  };
}

export const demoScenarios: DemoScenario[] = [
  {
    id: "finance-invoice-threshold",
    title: "Finance invoice threshold labeling",
    goal: "Verify invoice detection, amount extraction, finance labeling, and approval request behavior.",
    sampleEmail: {
      from: "billing@vendor.example",
      to: ["backupandrej7@gmail.com"],
      subject: "Invoice INV-9382 for urgent customs handling",
      bodyText:
        "Hello team, please review the attached invoice for 820 EUR related to urgent customs handling. We need approval today.",
      attachments: [
        {
          filename: "invoice-inv-9382.pdf",
          mimeType: "application/pdf",
          extractedText:
            "Invoice INV-9382 Total Amount EUR 820 Due date 2026-03-20 Customs handling service."
        }
      ]
    },
    expected: {
      intent: "invoice_review",
      matchedRuleName: "High-value invoice review",
      expectedActions: ["APPLY_LABEL", "REQUEST_APPROVAL"],
      notes: ["Label should target Finance/HighValue.", "Approval should remain required."]
    }
  },
  {
    id: "contract-expiry-urgent",
    title: "Contract expiry urgency detection",
    goal: "Verify PDF text extraction, expiry date detection, and urgent contract labeling.",
    sampleEmail: {
      from: "legal@northstar.example",
      to: ["backupandrej7@gmail.com"],
      subject: "Contract reminder for NorthStar Storage",
      bodyText:
        "Please check the attached PDF contract. It includes an expiration date and may need urgent renewal handling.",
      attachments: [
        {
          filename: "northstar-contract.pdf",
          mimeType: "application/pdf",
          extractedText:
            "Master services agreement. Expiration Date 2026-04-12. Renewal requires 30 days written notice."
        }
      ]
    },
    expected: {
      intent: "contract_review",
      matchedRuleName: "Urgent contract expiry",
      expectedActions: ["APPLY_LABEL"],
      notes: ["Label should target Contracts/Urgent.", "No outbound draft should be produced."]
    }
  },
  {
    id: "knowledge-battery-reply",
    title: "Knowledge-based compliance draft",
    goal: "Verify retrieval from uploaded compliance docs and a cited draft response.",
    sampleEmail: {
      from: "support@customer.example",
      to: ["backupandrej7@gmail.com"],
      subject: "Question about shipping batteries to Warsaw",
      bodyText:
        "Can you confirm whether lithium batteries are allowed on the economy lane to Warsaw and cite the relevant shipping policy?",
      attachments: []
    },
    expected: {
      intent: "shipping_policy_question",
      matchedRuleName: "Battery shipping knowledge reply",
      expectedActions: ["ANSWER_WITH_KNOWLEDGE"],
      notes: ["Draft payload should include retrieved compliance context.", "Approval remains required before sending."]
    }
  },
  {
    id: "vip-complaint-escalation",
    title: "VIP complaint escalation",
    goal: "Verify VIP sentiment handling, escalation planning, and task creation for high-risk complaints.",
    sampleEmail: {
      from: "vip@enterprise-client.example",
      to: ["backupandrej7@gmail.com"],
      subject: "Very disappointed with the relocation service",
      bodyText:
        "We are extremely disappointed with the relocation service and the customs delay. This is unacceptable for a VIP account and needs management attention immediately.",
      labels: ["VIP"],
      attachments: []
    },
    expected: {
      intent: "complaint",
      matchedRuleName: "VIP complaint escalation",
      expectedActions: ["ESCALATE", "CREATE_TASK"],
      notes: ["Escalation should remain approval-gated.", "No apology should be auto-sent."]
    }
  },
  {
    id: "deadline-sheet-overdue",
    title: "Spreadsheet overdue summary",
    goal: "Verify overdue date extraction from spreadsheet-like attachments and summary generation.",
    sampleEmail: {
      from: "planner@internal.example",
      to: ["backupandrej7@gmail.com"],
      subject: "Spreadsheet with overdue move deadlines",
      bodyText: "Please review the attached CSV and summarize which deadlines are overdue as of today.",
      attachments: [
        {
          filename: "deadline-tracker.csv",
          mimeType: "text/csv",
          extractedText:
            "Project,Deadline,Owner Warehouse move,2026-03-10,Marta VIP relocation quote,2026-03-28,Sales Customs filing,2026-03-01,Legal"
        }
      ]
    },
    expected: {
      intent: "spreadsheet_review",
      matchedRuleName: "Overdue spreadsheet summary",
      expectedActions: ["SUMMARIZE"],
      notes: ["Summary should highlight rows earlier than 2026-03-17.", "No approval required by default."]
    }
  },
  {
    id: "quote-draft-pricing",
    title: "Quote draft with pricing lookup",
    goal: "Verify pricing retrieval and safe draft generation without auto-send.",
    sampleEmail: {
      from: "quotes@acme-logistics.com",
      to: ["sales@supreme-ai.demo"],
      subject: "Request for moving quote Berlin to Warsaw",
      bodyText:
        "Please send a quote for a move from Berlin to Warsaw next month. We need pricing, packing options, and whether express scheduling is available.",
      attachments: []
    },
    expected: {
      intent: "quote_request",
      matchedRuleName: "Quote request draft",
      expectedActions: ["CREATE_DRAFT"],
      notes: ["Draft should include pricing references.", "Approval remains required before any send operation."]
    }
  }
];
