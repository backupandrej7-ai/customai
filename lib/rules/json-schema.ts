export const structuredRuleJsonSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://schemas.supreme-ai.local/structured-rule.v1.json",
  title: "Supreme AI Structured Rule",
  type: "object",
  additionalProperties: true,
  required: [
    "schemaVersion",
    "name",
    "trigger",
    "enabled",
    "dryRunOnly",
    "priority",
    "sourcesToInspect",
    "conditions",
    "requiresDocumentExtraction",
    "documentExtraction",
    "extractionTasks",
    "actions",
    "riskLevel",
    "approvalRequired",
    "parsedConfidence",
    "conflictHints",
    "safetyNotes",
    "testCases"
  ],
  properties: {
    schemaVersion: {
      const: "supreme-ai.rule.v1"
    },
    name: {
      type: "string",
      minLength: 3,
      maxLength: 140
    },
    originalRuleText: {
      type: "string"
    },
    description: {
      type: "string",
      maxLength: 500
    },
    trigger: {
      type: "object",
      additionalProperties: false,
      required: ["event", "emailProfileIds", "runMode"],
      properties: {
        event: {
          enum: ["email.received", "email.thread_updated", "manual.simulation"]
        },
        emailProfileIds: {
          type: "array",
          items: { type: "string" }
        },
        runMode: {
          enum: ["SIMULATION", "LIVE", "SANDBOX"]
        }
      }
    },
    enabled: {
      type: "boolean"
    },
    dryRunOnly: {
      type: "boolean"
    },
    priority: {
      type: "integer",
      minimum: 1,
      maximum: 1000
    },
    parsedIntent: {
      type: "object"
    },
    appliesTo: {
      type: "object"
    },
    sourcesToInspect: {
      type: "array",
      minItems: 1,
      items: {
        enum: [
          "email.subject",
          "email.body",
          "email.metadata",
          "attachments.text",
          "attachments.tables",
          "knowledge_base",
          "thread.history"
        ]
      }
    },
    conditions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "field", "operator", "caseSensitive", "confidenceThreshold"],
        properties: {
          id: { type: "string" },
          field: {
            enum: [
              "email.subject",
              "email.body",
              "email.sender",
              "email.labels",
              "attachment.mimeType",
              "attachment.filename",
              "attachment.text",
              "document.semantic_match",
              "fact.amount",
              "fact.currency",
              "fact.date",
              "fact.intent",
              "fact.sentiment",
              "fact.entity"
            ]
          },
          operator: {
            enum: [
              "contains",
              "not_contains",
              "equals",
              "not_equals",
              "greater_than",
              "greater_than_or_equal",
              "less_than",
              "less_than_or_equal",
              "within_days",
              "in_list",
              "exists"
            ]
          },
          value: {},
          caseSensitive: { type: "boolean" },
          confidenceThreshold: {
            type: "number",
            minimum: 0,
            maximum: 1
          }
        }
      }
    },
    requiredEvidence: {
      type: "array"
    },
    extractionTargets: {
      type: "array"
    },
    requiresDocumentExtraction: {
      type: "boolean"
    },
    documentExtraction: {
      type: "object",
      additionalProperties: false,
      required: ["enabled", "mode", "documentTypes", "fields", "conditions"],
      properties: {
        enabled: {
          type: "boolean"
        },
        mode: {
          enum: ["single_record", "multi_row", "inferred"]
        },
        documentTypes: {
          type: "array",
          items: {
            type: "string"
          }
        },
        fields: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["id", "key", "label", "instructions", "outputType", "required"],
            properties: {
              id: { type: "string" },
              key: { type: "string" },
              label: { type: "string" },
              instructions: { type: "string" },
              outputType: {
                enum: ["string", "number", "date", "boolean", "json"]
              },
              required: { type: "boolean" }
            }
          }
        },
        outputDatasetKey: {
          type: "string"
        },
        conditions: {
          type: "object",
          additionalProperties: false,
          required: ["attachmentKeywords", "requiresAttachments", "overdueOnly"],
          properties: {
            attachmentKeywords: {
              type: "array",
              items: {
                type: "string"
              }
            },
            requiresAttachments: {
              type: "boolean"
            },
            overdueOnly: {
              type: "boolean"
            }
          }
        }
      }
    },
    extractionTasks: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "target", "instructions", "outputType", "required"],
        properties: {
          id: { type: "string" },
          target: { type: "string" },
          instructions: { type: "string" },
          outputType: {
            enum: ["string", "number", "date", "boolean", "table", "json"]
          },
          required: { type: "boolean" }
        }
      }
    },
    actions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "type", "config", "humanApprovalRequired"],
        properties: {
          id: { type: "string" },
          type: {
            enum: [
              "APPLY_LABEL",
              "REMOVE_LABEL",
              "MARK_READ",
              "MARK_UNREAD",
              "ARCHIVE",
              "CREATE_DRAFT",
              "REPLY",
              "REPLY_ALL",
              "FORWARD",
              "ESCALATE",
              "NOTIFY",
              "EXTRACT_FACTS",
              "SUMMARIZE",
              "CREATE_TASK",
              "ANSWER_WITH_KNOWLEDGE",
              "REQUEST_APPROVAL"
            ]
          },
          config: {
            type: "object",
            additionalProperties: true
          },
          humanApprovalRequired: { type: "boolean" }
        }
      }
    },
    actionsAllowed: {
      type: "array",
      items: { type: "string" }
    },
    actionsRequired: {
      type: "array",
      items: { type: "string" }
    },
    actionsForbidden: {
      type: "array",
      items: { type: "string" }
    },
    decisionPolicy: {
      type: "object"
    },
    noActionConditions: {
      type: "array"
    },
    riskLevel: {
      enum: ["LOW", "MEDIUM", "HIGH", "CRITICAL"]
    },
    approvalRequired: { type: "boolean" },
    parsedConfidence: {
      type: "number",
      minimum: 0,
      maximum: 1
    },
    conflictHints: {
      type: "array",
      items: { type: "string" }
    },
    ambiguityWarnings: {
      type: "array",
      items: { type: "string" }
    },
    safetyNotes: {
      type: "array",
      items: { type: "string" }
    },
    rulePreview: {
      type: "object"
    },
    testCases: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "expectedOutcome", "sampleInputSummary"],
        properties: {
          name: { type: "string" },
          expectedOutcome: { type: "string" },
          sampleInputSummary: { type: "string" }
        }
      }
    }
  }
} as const;
