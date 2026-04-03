import { defaultDocumentExtractionConfig, structuredRuleSchema } from "../lib/rules/schema";

export const seedUser = {
  email: "admin@supreme.com",
  name: "Supreme Admin"
};

export const seedWorkspace = {
  name: "Supreme AI Demo Workspace",
  slug: "supreme-ai-demo",
  settings: {
    timezone: "Europe/Warsaw",
    companyName: "Supreme AI Logistics Group",
    simulationDefault: true,
    aiPolicy: {
      autoExecute: false,
      allowAutoSend: false,
      forceApprovalForAllActions: false
    }
  }
};

export const seedEmailProfiles = [
  {
    provider: "DEMO" as const,
    emailAddress: "backupandrej7@gmail.com",
    displayName: "Primary Connected Inbox",
    settings: {
      mode: "sandbox",
      humanApprovalDefault: true
    }
  },
  {
    provider: "DEMO" as const,
    emailAddress: "sales@supreme-ai.demo",
    displayName: "Sales Inbox",
    settings: {
      mode: "sandbox",
      humanApprovalDefault: true
    }
  }
];

export const seedNaturalLanguageRules = [
  "Put all invoices above 300 euros into Finance/HighValue and mark for approval.",
  "If a PDF mentions expiration date within the next 45 days, add label Contracts/Urgent.",
  "If the sender is a VIP client and tone is negative, escalate to me.",
  "If an attachment is an Excel file with overdue dates, summarize the overdue rows.",
  "When someone asks about shipping batteries, search our compliance PDFs and draft a reply citing the relevant rule.",
  "If the customer asks for a quote, use the pricing spreadsheet and create a draft response."
];

const legacySeedStructuredRules = [
  {
    name: "High-value invoice review",
    naturalLanguage: "Put all invoices above 300 euros into Finance/HighValue and mark for approval.",
    mode: "AUTO_LABEL_ONLY",
    status: "ACTIVE",
    priority: 20,
    riskLevel: "MEDIUM",
    approvalRequired: true,
    structuredRule: {
      schemaVersion: "supreme-ai.rule.v1",
      name: "High-value invoice review",
      originalRuleText: "Put all invoices above 300 euros into Finance/HighValue and mark for approval.",
      trigger: {
        event: "email.received",
        emailProfileIds: [],
        runMode: "LIVE"
      },
      enabled: true,
      dryRunOnly: false,
      priority: 20,
      sourcesToInspect: ["email.subject", "email.body", "attachments.text"],
      conditions: [
        {
          id: "invoice-keyword",
          field: "email.body",
          operator: "contains",
          value: "invoice",
          caseSensitive: false,
          confidenceThreshold: 0.7
        },
        {
          id: "invoice-amount-threshold",
          field: "fact.amount",
          operator: "greater_than",
          value: 300,
          caseSensitive: false,
          confidenceThreshold: 0.7
        }
      ],
      ...defaultDocumentExtractionConfig,
      extractionTasks: [
        {
          id: "extract-invoice-amount",
          target: "invoice_amount",
          instructions: "Extract the invoice amount and currency from the email body or attachments.",
          outputType: "number",
          required: true
        }
      ],
      actions: [
        {
          id: "apply-finance-label",
          type: "APPLY_LABEL",
          config: {
            label: "Finance/HighValue"
          },
          humanApprovalRequired: false
        },
        {
          id: "request-approval",
          type: "REQUEST_APPROVAL",
          config: {
            reason: "Invoice threshold exceeded 300 EUR."
          },
          humanApprovalRequired: true
        }
      ],
      riskLevel: "MEDIUM",
      approvalRequired: true,
      parsedConfidence: 0.9,
      conflictHints: [],
      safetyNotes: ["Never pay, forward, or archive invoices automatically."],
      testCases: []
    }
  },
  {
    name: "Urgent contract expiry",
    naturalLanguage: "If a PDF mentions expiration date within the next 45 days, add label Contracts/Urgent.",
    mode: "AUTO_LABEL_ONLY",
    status: "ACTIVE",
    priority: 25,
    riskLevel: "MEDIUM",
    approvalRequired: false,
    structuredRule: {
      schemaVersion: "supreme-ai.rule.v1",
      name: "Urgent contract expiry",
      originalRuleText: "If a PDF mentions expiration date within the next 45 days, add label Contracts/Urgent.",
      trigger: {
        event: "email.received",
        emailProfileIds: [],
        runMode: "LIVE"
      },
      enabled: true,
      dryRunOnly: false,
      priority: 25,
      sourcesToInspect: ["email.body", "attachments.text"],
      conditions: [
        {
          id: "contract-pdf",
          field: "attachment.mimeType",
          operator: "equals",
          value: "application/pdf",
          caseSensitive: false,
          confidenceThreshold: 0.7
        },
        {
          id: "expiry-window",
          field: "fact.date",
          operator: "within_days",
          value: 45,
          caseSensitive: false,
          confidenceThreshold: 0.65
        }
      ],
      ...defaultDocumentExtractionConfig,
      extractionTasks: [
        {
          id: "extract-contract-expiry",
          target: "contract_expiry_date",
          instructions: "Find the expiration date in the PDF contract attachment.",
          outputType: "date",
          required: true
        }
      ],
      actions: [
        {
          id: "label-contract-urgent",
          type: "APPLY_LABEL",
          config: {
            label: "Contracts/Urgent"
          },
          humanApprovalRequired: false
        }
      ],
      riskLevel: "MEDIUM",
      approvalRequired: false,
      parsedConfidence: 0.88,
      conflictHints: [],
      safetyNotes: [],
      testCases: []
    }
  },
  {
    name: "VIP complaint escalation",
    naturalLanguage: "If the sender is a VIP client and tone is negative, escalate to me.",
    mode: "SUGGEST_ONLY",
    status: "ACTIVE",
    priority: 15,
    riskLevel: "HIGH",
    approvalRequired: true,
    structuredRule: {
      schemaVersion: "supreme-ai.rule.v1",
      name: "VIP complaint escalation",
      originalRuleText: "If the sender is a VIP client and tone is negative, escalate to me.",
      trigger: {
        event: "email.received",
        emailProfileIds: [],
        runMode: "LIVE"
      },
      enabled: true,
      dryRunOnly: false,
      priority: 15,
      sourcesToInspect: ["email.subject", "email.body", "email.metadata"],
      conditions: [
        {
          id: "vip-entity",
          field: "fact.entity",
          operator: "contains",
          value: "VIP",
          caseSensitive: false,
          confidenceThreshold: 0.6
        },
        {
          id: "negative-tone",
          field: "fact.sentiment",
          operator: "equals",
          value: "negative",
          caseSensitive: false,
          confidenceThreshold: 0.7
        }
      ],
      ...defaultDocumentExtractionConfig,
      extractionTasks: [
        {
          id: "complaint-detection",
          target: "complaint_signal",
          instructions: "Detect complaint, frustration, or service failure language.",
          outputType: "boolean",
          required: true
        }
      ],
      actions: [
        {
          id: "escalate-vip",
          type: "ESCALATE",
          config: {
            queue: "executive-review",
            priority: "high"
          },
          humanApprovalRequired: true
        },
        {
          id: "create-task",
          type: "CREATE_TASK",
          config: {
            title: "Follow up with VIP complaint",
            priority: "high"
          },
          humanApprovalRequired: true
        }
      ],
      riskLevel: "HIGH",
      approvalRequired: true,
      parsedConfidence: 0.87,
      conflictHints: [],
      safetyNotes: ["Do not send apologies or compensation offers automatically."],
      testCases: []
    }
  },
  {
    name: "Overdue spreadsheet summary",
    naturalLanguage: "If an attachment is an Excel file with overdue dates, summarize the overdue rows.",
    mode: "SUGGEST_ONLY",
    status: "ACTIVE",
    priority: 40,
    riskLevel: "MEDIUM",
    approvalRequired: false,
    structuredRule: {
      schemaVersion: "supreme-ai.rule.v1",
      name: "Overdue spreadsheet summary",
      originalRuleText: "If an attachment is an Excel file with overdue dates, summarize the overdue rows.",
      trigger: {
        event: "email.received",
        emailProfileIds: [],
        runMode: "LIVE"
      },
      enabled: true,
      dryRunOnly: false,
      priority: 40,
      sourcesToInspect: ["attachments.tables", "attachments.text"],
      conditions: [
        {
          id: "spreadsheet-csv",
          field: "attachment.filename",
          operator: "contains",
          value: ".csv",
          caseSensitive: false,
          confidenceThreshold: 0.6
        }
      ],
      ...defaultDocumentExtractionConfig,
      extractionTasks: [
        {
          id: "extract-overdue-rows",
          target: "deadline_rows",
          instructions: "Extract spreadsheet rows whose due date is earlier than today.",
          outputType: "table",
          required: true
        }
      ],
      actions: [
        {
          id: "summarize-overdue",
          type: "SUMMARIZE",
          config: {
            focus: "overdue_rows"
          },
          humanApprovalRequired: false
        }
      ],
      riskLevel: "MEDIUM",
      approvalRequired: false,
      parsedConfidence: 0.84,
      conflictHints: [],
      safetyNotes: [],
      testCases: []
    }
  },
  {
    name: "Battery shipping knowledge reply",
    naturalLanguage: "When someone asks about shipping batteries, search our compliance PDFs and draft a reply citing the relevant rule.",
    mode: "AUTO_DRAFT",
    status: "ACTIVE",
    priority: 30,
    riskLevel: "MEDIUM",
    approvalRequired: true,
    structuredRule: {
      schemaVersion: "supreme-ai.rule.v1",
      name: "Battery shipping knowledge reply",
      originalRuleText: "When someone asks about shipping batteries, search our compliance PDFs and draft a reply citing the relevant rule.",
      trigger: {
        event: "email.received",
        emailProfileIds: [],
        runMode: "LIVE"
      },
      enabled: true,
      dryRunOnly: false,
      priority: 30,
      sourcesToInspect: ["email.body", "knowledge_base"],
      conditions: [
        {
          id: "battery-question",
          field: "email.body",
          operator: "contains",
          value: "battery",
          caseSensitive: false,
          confidenceThreshold: 0.7
        },
        {
          id: "shipping-question",
          field: "email.body",
          operator: "contains",
          value: "shipping",
          caseSensitive: false,
          confidenceThreshold: 0.7
        }
      ],
      ...defaultDocumentExtractionConfig,
      extractionTasks: [
        {
          id: "shipping-restrictions",
          target: "shipping_restriction",
          instructions: "Retrieve relevant battery shipping restrictions from uploaded compliance documents.",
          outputType: "string",
          required: true
        }
      ],
      actions: [
        {
          id: "knowledge-draft",
          type: "ANSWER_WITH_KNOWLEDGE",
          config: {
            query: "shipping batteries restrictions",
            citationRequired: true
          },
          humanApprovalRequired: true
        }
      ],
      riskLevel: "MEDIUM",
      approvalRequired: true,
      parsedConfidence: 0.85,
      conflictHints: [],
      safetyNotes: ["Keep reply as draft only until approved."],
      testCases: []
    }
  },
  {
    name: "Quote request draft",
    naturalLanguage: "If the customer asks for a quote, use the pricing spreadsheet and create a draft response.",
    mode: "AUTO_DRAFT",
    status: "ACTIVE",
    priority: 35,
    riskLevel: "MEDIUM",
    approvalRequired: true,
    structuredRule: {
      schemaVersion: "supreme-ai.rule.v1",
      name: "Quote request draft",
      originalRuleText: "If the customer asks for a quote, use the pricing spreadsheet and create a draft response.",
      trigger: {
        event: "email.received",
        emailProfileIds: [],
        runMode: "LIVE"
      },
      enabled: true,
      dryRunOnly: false,
      priority: 35,
      sourcesToInspect: ["email.body", "knowledge_base", "attachments.tables"],
      conditions: [
        {
          id: "quote-request",
          field: "email.body",
          operator: "contains",
          value: "quote",
          caseSensitive: false,
          confidenceThreshold: 0.7
        }
      ],
      ...defaultDocumentExtractionConfig,
      extractionTasks: [
        {
          id: "pricing-rows",
          target: "pricing_rows",
          instructions: "Retrieve pricing rows matching the requested route or service type.",
          outputType: "table",
          required: true
        }
      ],
      actions: [
        {
          id: "draft-quote-response",
          type: "CREATE_DRAFT",
          config: {
            template: "quote-response",
            includePricing: true
          },
          humanApprovalRequired: true
        }
      ],
      riskLevel: "MEDIUM",
      approvalRequired: true,
      parsedConfidence: 0.85,
      conflictHints: [],
      safetyNotes: ["Do not send pricing responses automatically."],
      testCases: []
    }
  }
].map((rule) => ({
  ...rule,
  structuredRule: structuredRuleSchema.parse(rule.structuredRule)
}));

export const legacyFakeRuleNames = legacySeedStructuredRules.map((rule) => rule.name);
export const seedStructuredRules: typeof legacySeedStructuredRules = [];

export const seedDocuments = [
  {
    title: "Battery Shipping Restrictions",
    filename: "battery-shipping-policy.txt",
    mimeType: "text/plain",
    storageKey: "seed/battery-shipping-policy.txt",
    parsedText:
      "Lithium batteries require declaration and may be prohibited on economy lanes. Air cargo restrictions vary by carrier. Always cite the compliance policy before drafting a reply.",
    extractedFacts: {
      candidateDates: [],
      expiryCandidates: [],
      overdueRows: [],
      pricingRows: []
    },
    chunks: [
      "Lithium batteries require declaration and may be prohibited on economy lanes.",
      "Air cargo restrictions vary by carrier. Always cite the compliance policy before drafting a reply."
    ]
  },
  {
    title: "2026 Moving Price Matrix",
    filename: "moving-price-matrix.csv",
    mimeType: "text/csv",
    storageKey: "seed/moving-price-matrix.csv",
    parsedText:
      "Route,BasePriceEUR,Notes Berlin-Warsaw,1450 Standard move Paris-Berlin,1300 No packing included Berlin-Warsaw Express,1668 Includes 15 percent express uplift Packing Service,240 Add-on service",
    extractedFacts: {
      candidateDates: [],
      expiryCandidates: [],
      overdueRows: [],
      pricingRows: [
        {
          content: "Berlin-Warsaw,1450,Standard move",
          sheetName: "Sheet1",
          rowStart: 2
        }
      ]
    },
    chunks: [
      "Berlin-Warsaw standard move starts at 1450 EUR.",
      "Packing service adds 240 EUR. Express scheduling adds 15 percent."
    ]
  },
  {
    title: "Contract Renewal Calendar",
    filename: "contract-renewal-calendar.txt",
    mimeType: "text/plain",
    storageKey: "seed/contract-renewal-calendar.txt",
    parsedText:
      "Master services agreement with NorthStar Storage. Expiration Date: 2026-04-12. Renewal requires written notice 30 days in advance.",
    extractedFacts: {
      candidateDates: [{ raw: "2026-04-12", isoDate: "2026-04-12" }],
      expiryCandidates: [{ raw: "2026-04-12", isoDate: "2026-04-12", pageStart: 1 }],
      overdueRows: [],
      pricingRows: []
    },
    chunks: [
      "Master services agreement with NorthStar Storage. Expiration Date: 2026-04-12.",
      "Renewal requires written notice 30 days in advance."
    ]
  },
  {
    title: "Deadline Tracker",
    filename: "deadline-tracker.csv",
    mimeType: "text/csv",
    storageKey: "seed/deadline-tracker.csv",
    parsedText:
      "Project,Deadline,Owner Warehouse move,2026-03-10,Marta VIP relocation quote,2026-03-28,Sales Customs filing,2026-03-01,Legal",
    extractedFacts: {
      candidateDates: [
        { raw: "2026-03-10", isoDate: "2026-03-10" },
        { raw: "2026-03-28", isoDate: "2026-03-28" },
        { raw: "2026-03-01", isoDate: "2026-03-01" }
      ],
      expiryCandidates: [],
      overdueRows: [
        {
          content: "Warehouse move,2026-03-10,Marta",
          isoDate: "2026-03-10",
          daysPastDue: 7,
          sheetName: "Sheet1",
          rowStart: 2
        },
        {
          content: "Customs filing,2026-03-01,Legal",
          isoDate: "2026-03-01",
          daysPastDue: 16,
          sheetName: "Sheet1",
          rowStart: 4
        }
      ],
      pricingRows: []
    },
    chunks: [
      "Warehouse move deadline 2026-03-10 owner Marta.",
      "VIP relocation quote deadline 2026-03-28 owner Sales.",
      "Customs filing deadline 2026-03-01 owner Legal."
    ]
  }
];

export const seedEmails = [
  {
    externalId: "demo-email-invoice-001",
    threadExternalId: "demo-thread-invoice-001",
    profileEmail: "backupandrej7@gmail.com",
    subject: "Invoice INV-9382 for urgent customs handling",
    snippet: "Please review attached invoice of 820 EUR.",
    bodyText:
      "Hello team, please review the attached invoice for 820 EUR related to urgent customs handling. We need approval today.",
    fromAddress: "billing@vendor.example",
    toAddresses: ["backupandrej7@gmail.com"],
    labels: ["INBOX"],
    processingState: "PROCESSED" as const,
    attachments: [
      {
        filename: "invoice-inv-9382.pdf",
        mimeType: "application/pdf",
        extractedText:
          "Invoice INV-9382 Total Amount EUR 820 Due date 2026-03-20 Customs handling service."
      }
    ]
  },
  {
    externalId: "demo-email-contract-001",
    threadExternalId: "demo-thread-contract-001",
    profileEmail: "backupandrej7@gmail.com",
    subject: "Contract reminder for NorthStar Storage",
    snippet: "The attached contract expires on 2026-04-12.",
    bodyText:
      "Please check the attached PDF contract. It includes an expiration date and may need urgent renewal handling.",
    fromAddress: "legal@northstar.example",
    toAddresses: ["backupandrej7@gmail.com"],
    labels: ["INBOX"],
    processingState: "PROCESSED" as const,
    attachments: [
      {
        filename: "northstar-contract.pdf",
        mimeType: "application/pdf",
        extractedText:
          "Master services agreement. Expiration Date 2026-04-12. Renewal requires 30 days written notice."
      }
    ]
  },
  {
    externalId: "demo-email-vip-complaint-001",
    threadExternalId: "demo-thread-vip-complaint-001",
    profileEmail: "backupandrej7@gmail.com",
    subject: "Very disappointed with the relocation service",
    snippet: "This is unacceptable for a VIP account.",
    bodyText:
      "We are extremely disappointed with the relocation service and the customs delay. This is unacceptable for a VIP account and needs management attention immediately.",
    fromAddress: "vip@enterprise-client.example",
    toAddresses: ["backupandrej7@gmail.com"],
    labels: ["INBOX", "VIP"],
    processingState: "NEEDS_APPROVAL" as const,
    attachments: []
  },
  {
    externalId: "demo-email-battery-001",
    threadExternalId: "demo-thread-battery-001",
    profileEmail: "backupandrej7@gmail.com",
    subject: "Question about shipping batteries to Warsaw",
    snippet: "Can you confirm the restriction and cite the policy?",
    bodyText:
      "Can you confirm whether lithium batteries are allowed on the economy lane to Warsaw and cite the relevant shipping policy?",
    fromAddress: "support@customer.example",
    toAddresses: ["backupandrej7@gmail.com"],
    labels: ["INBOX"],
    processingState: "PROCESSED" as const,
    attachments: []
  },
  {
    externalId: "demo-email-quote-001",
    threadExternalId: "demo-thread-quote-001",
    profileEmail: "sales@supreme-ai.demo",
    subject: "Request for moving quote Berlin to Warsaw",
    snippet: "Please send pricing and packing options.",
    bodyText:
      "Please send a quote for a move from Berlin to Warsaw next month. We need pricing, packing options, and whether express scheduling is available.",
    fromAddress: "quotes@acme-logistics.com",
    toAddresses: ["sales@supreme-ai.demo"],
    labels: ["INBOX"],
    processingState: "PROCESSED" as const,
    attachments: []
  },
  {
    externalId: "demo-email-deadlines-001",
    threadExternalId: "demo-thread-deadlines-001",
    profileEmail: "backupandrej7@gmail.com",
    subject: "Spreadsheet with overdue move deadlines",
    snippet: "Please summarize the overdue rows.",
    bodyText:
      "Please review the attached CSV and summarize which deadlines are overdue as of today.",
    fromAddress: "planner@internal.example",
    toAddresses: ["backupandrej7@gmail.com"],
    labels: ["INBOX"],
    processingState: "PROCESSED" as const,
    attachments: [
      {
        filename: "deadline-tracker.csv",
        mimeType: "text/csv",
        extractedText:
          "Project,Deadline,Owner Warehouse move,2026-03-10,Marta VIP relocation quote,2026-03-28,Sales Customs filing,2026-03-01,Legal"
      }
    ]
  }
];

export const seedModelConfigs = [
  {
    purpose: "CLASSIFICATION" as const,
    primaryModel: "openrouter/free",
    fallbackModel: "openrouter/auto",
    demoModel: "openrouter/free",
    temperature: 0,
    maxTokens: 900,
    timeoutMs: 30000
  },
  {
    purpose: "RULE_PARSING" as const,
    primaryModel: "openrouter/free",
    fallbackModel: "openrouter/auto",
    demoModel: "openrouter/free",
    temperature: 0,
    maxTokens: 2200,
    timeoutMs: 45000
  },
  {
    purpose: "PLANNING" as const,
    primaryModel: "openrouter/free",
    fallbackModel: "openrouter/auto",
    demoModel: "openrouter/free",
    temperature: 0.1,
    maxTokens: 2200,
    timeoutMs: 50000
  },
  {
    purpose: "DRAFTING" as const,
    primaryModel: "openrouter/auto",
    fallbackModel: "openrouter/auto",
    demoModel: "openrouter/free",
    temperature: 0.3,
    maxTokens: 2400,
    timeoutMs: 50000
  },
  {
    purpose: "DOCUMENT_QA" as const,
    primaryModel: "openrouter/free",
    fallbackModel: "openrouter/auto",
    demoModel: "openrouter/free",
    temperature: 0,
    maxTokens: 1600,
    timeoutMs: 45000
  },
  {
    purpose: "FACT_EXTRACTION" as const,
    primaryModel: "openrouter/free",
    fallbackModel: "openrouter/auto",
    demoModel: "openrouter/free",
    temperature: 0,
    maxTokens: 1400,
    timeoutMs: 45000
  }
];
