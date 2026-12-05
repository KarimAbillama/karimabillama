/**
 * Database schema — Phase 1 operational slice.
 *
 * Conventions
 *  - Quantities: numeric(18,4) in the item's BASE unit unless a column says otherwise.
 *  - Money: numeric(18,2) in AED; unit prices/costs numeric(18,4).
 *  - Statuses are text + CHECK constraints (easier to evolve than Postgres enums).
 *  - Date-only business fields use `date` (Dubai local date); events use timestamptz (stored UTC).
 *  - stock_movements is an append-only ledger (enforced by a trigger in a custom migration).
 */
import { sql } from "drizzle-orm";
import {
  pgTable,
  uuid,
  text,
  boolean,
  integer,
  numeric,
  date,
  timestamp,
  jsonb,
  bigserial,
  primaryKey,
  unique,
  index,
  uniqueIndex,
  check,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

const qty = (name: string) => numeric(name, { precision: 18, scale: 4 });
const money = (name: string) => numeric(name, { precision: 18, scale: 2 });
const rate = (name: string) => numeric(name, { precision: 18, scale: 4 });
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const ts = (name: string) => timestamp(name, { withTimezone: true });

// ───────────────────────────── Organisation & access ─────────────────────────────

export const organizationSettings = pgTable("organization_settings", {
  id: integer("id").primaryKey().default(1),
  legalName: text("legal_name").notNull(),
  tradeName: text("trade_name").notNull(),
  trn: text("trn"),
  baseCurrency: text("base_currency").notNull().default("AED"),
  timezone: text("timezone").notNull().default("Asia/Dubai"),
  // "WAC" = moving weighted average cost. PROPOSED default, must be confirmed by the accountant.
  inventoryValuationMethod: text("inventory_valuation_method").notNull().default("WAC"),
  valuationMethodConfirmed: boolean("valuation_method_confirmed").notNull().default(false),
  allowNegativeStock: boolean("allow_negative_stock").notNull().default(false),
}, (t) => [check("organization_settings_singleton", sql`${t.id} = 1`)]);

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull(),
  fullName: text("full_name").notNull(),
  jobTitle: text("job_title"),
  passwordHash: text("password_hash").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  failedLoginCount: integer("failed_login_count").notNull().default(0),
  lockedUntil: ts("locked_until"),
  lastLoginAt: ts("last_login_at"),
  // Set for accounts created with a temporary password; cleared when the user sets their own (A-40).
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  // Two-step sign-in (TOTP, RFC 6238). The secret is only set once the person confirms a code (A-53).
  totpSecret: text("totp_secret"),
  totpEnabledAt: ts("totp_enabled_at"),
  // SHA-256 hashes of one-time recovery codes; a used code is removed.
  totpRecoveryHashes: jsonb("totp_recovery_hashes").$type<string[]>(),
  // Email alerts: "instant" (each assignment + morning summary), "daily" (summary only), "off".
  emailAlerts: text("email_alerts").notNull().default("instant").$type<"instant" | "daily" | "off">(),
  phone: text("phone"),
  createdAt: createdAt(),
}, (t) => [unique("users_email_unique").on(t.email), check("users_email_lower", sql`${t.email} = lower(${t.email})`)]);

export const sessions = pgTable("sessions", {
  // SHA-256 hash of the random session token; the raw token only lives in the user's cookie.
  tokenHash: text("token_hash").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
  expiresAt: ts("expires_at").notNull(),
  lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
  ip: text("ip"),
  userAgent: text("user_agent"),
}, (t) => [index("sessions_user_idx").on(t.userId)]);

export const roles = pgTable("roles", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: text("key").notNull(),
  name: text("name").notNull(),
  description: text("description"),
  // Company-wide roles (director, procurement, central stores) see every project.
  allProjects: boolean("all_projects").notNull().default(false),
  isSystem: boolean("is_system").notNull().default(true),
}, (t) => [unique("roles_key_unique").on(t.key)]);

export const rolePermissions = pgTable("role_permissions", {
  roleId: uuid("role_id").notNull().references(() => roles.id, { onDelete: "cascade" }),
  permission: text("permission").notNull(),
}, (t) => [primaryKey({ columns: [t.roleId, t.permission] })]);

export const userRoles = pgTable("user_roles", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  roleId: uuid("role_id").notNull().references(() => roles.id, { onDelete: "restrict" }),
}, (t) => [primaryKey({ columns: [t.userId, t.roleId] })]);

// ───────────────────────────── Master data ─────────────────────────────

/** One record per external organisation; a company can be client AND supplier etc. */
export const companies = pgTable("companies", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  legalName: text("legal_name"),
  trn: text("trn"),
  address: text("address"),
  phone: text("phone"),
  email: text("email"),
  isClient: boolean("is_client").notNull().default(false),
  isConsultant: boolean("is_consultant").notNull().default(false),
  isSupplier: boolean("is_supplier").notNull().default(false),
  isSubcontractor: boolean("is_subcontractor").notNull().default(false),
  paymentTerms: text("payment_terms"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
}, (t) => [unique("companies_code_unique").on(t.code)]);

export const projects = pgTable("projects", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  clientCompanyId: uuid("client_company_id").references(() => companies.id),
  contractRef: text("contract_ref"),
  locationText: text("location_text"),
  plotNo: text("plot_no"),
  authorityJurisdiction: text("authority_jurisdiction"),
  status: text("status").notNull().default("active").$type<"planning" | "active" | "on_hold" | "completed" | "closed">(),
  startDate: date("start_date", { mode: "string" }),
  plannedEndDate: date("planned_end_date", { mode: "string" }),
  contractValue: money("contract_value"),
  // The consultant who reviews submittals, and how many calendar days the contract gives them (A-28).
  consultantCompanyId: uuid("consultant_company_id").references(() => companies.id),
  submittalReviewDays: integer("submittal_review_days").notNull().default(14),
  // Days the consultant has to answer an RFI unless the RFI states a date (A-36).
  rfiResponseDays: integer("rfi_response_days").notNull().default(7),
  createdAt: createdAt(),
}, (t) => [
  unique("projects_code_unique").on(t.code),
  check("projects_review_days_chk", sql`${t.submittalReviewDays} between 1 and 90`),
  check("projects_status_chk", sql`${t.status} in ('planning','active','on_hold','completed','closed')`),
]);

export const projectMembers = pgTable("project_members", {
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  addedAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.projectId, t.userId] }), index("project_members_user_idx").on(t.userId)]);

export const sites = pgTable("sites", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id),
  code: text("code").notNull(),
  name: text("name").notNull(),
}, (t) => [unique("sites_project_code_unique").on(t.projectId, t.code)]);

/** Stock locations. "transit" is a system location holding goods between dispatch and receipt. */
export const locations = pgTable("locations", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  type: text("type").notNull().$type<"warehouse" | "site_store" | "transit">(),
  projectId: uuid("project_id").references(() => projects.id),
  siteId: uuid("site_id").references(() => sites.id),
  isActive: boolean("is_active").notNull().default(true),
}, (t) => [
  unique("locations_code_unique").on(t.code),
  check("locations_type_chk", sql`${t.type} in ('warehouse','site_store','transit')`),
  check("locations_site_store_project_chk", sql`${t.type} <> 'site_store' or ${t.projectId} is not null`),
]);

/** Company-wide cost code library shared by procurement, inventory, labour and cost reports. */
export const costCodes = pgTable("cost_codes", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  category: text("category").notNull().$type<"material" | "labour" | "equipment" | "subcontract" | "overhead">(),
  isActive: boolean("is_active").notNull().default(true),
}, (t) => [unique("cost_codes_code_unique").on(t.code)]);

export const units = pgTable("units", {
  code: text("code").primaryKey(),
  name: text("name").notNull(),
  // Physical dimension. Conversions between different dimensions need an item-specific factor.
  dimension: text("dimension").notNull().$type<"count" | "length" | "area" | "volume" | "mass">(),
  // Factor to the dimension's reference unit (m, m2, m3, kg, l→m3 etc). Null for "count" packaging units.
  factorToReference: numeric("factor_to_reference", { precision: 24, scale: 10 }),
});

export const items = pgTable("items", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull(),
  description: text("description").notNull(),
  category: text("category").notNull(),
  specification: text("specification"),
  brand: text("brand"),
  baseUnit: text("base_unit").notNull().references(() => units.code),
  purchaseUnit: text("purchase_unit").references(() => units.code),
  minStock: qty("min_stock"),
  reorderLevel: qty("reorder_level"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
}, (t) => [unique("items_code_unique").on(t.code)]);

/** Item-specific packaging conversions, e.g. 1 bag of cement = 50 kg; 1 box = 20 pcs. */
export const itemUnitConversions = pgTable("item_unit_conversions", {
  itemId: uuid("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
  unitCode: text("unit_code").notNull().references(() => units.code),
  baseUnitsPerUnit: numeric("base_units_per_unit", { precision: 24, scale: 10 }).notNull(),
}, (t) => [primaryKey({ columns: [t.itemId, t.unitCode] }), check("iuc_positive", sql`${t.baseUnitsPerUnit} > 0`)]);

// ───────────────────────────── Numbering, audit, approvals ─────────────────────────────

export const documentSequences = pgTable("document_sequences", {
  key: text("key").primaryKey(),
  lastValue: integer("last_value").notNull().default(0),
});

export const auditEvents = pgTable("audit_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  userId: uuid("user_id").references(() => users.id),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id"),
  projectId: uuid("project_id").references(() => projects.id),
  details: jsonb("details"),
  ip: text("ip"),
}, (t) => [index("audit_entity_idx").on(t.entityType, t.entityId), index("audit_project_idx").on(t.projectId)]);

export type ApprovalDocType = "material_request" | "purchase_order";

/** Configurable approval rules. Placeholder thresholds are seeded and MUST be confirmed by EDGE. */
export const approvalRules = pgTable("approval_rules", {
  id: uuid("id").primaryKey().defaultRandom(),
  docType: text("doc_type").notNull().$type<ApprovalDocType>(),
  projectId: uuid("project_id").references(() => projects.id),
  minAmount: money("min_amount").notNull().default("0"),
  maxAmount: money("max_amount"),
  // Ordered role keys; each step must be approved by a different person holding that role.
  stepRoleKeys: jsonb("step_role_keys").notNull().$type<string[]>(),
  allowSelfApproval: boolean("allow_self_approval").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  description: text("description"),
});

export const approvalRequests = pgTable("approval_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  docType: text("doc_type").notNull().$type<ApprovalDocType>(),
  docId: uuid("doc_id").notNull(),
  docNumber: text("doc_number").notNull(),
  docRevision: integer("doc_revision").notNull(),
  projectId: uuid("project_id").notNull().references(() => projects.id),
  amount: money("amount"),
  ruleId: uuid("rule_id").references(() => approvalRules.id),
  status: text("status").notNull().$type<"pending" | "approved" | "rejected" | "superseded">(),
  requestedBy: uuid("requested_by").notNull().references(() => users.id),
  requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: ts("completed_at"),
}, (t) => [
  index("approval_requests_doc_idx").on(t.docType, t.docId),
  check("approval_requests_status_chk", sql`${t.status} in ('pending','approved','rejected','superseded')`),
]);

export const approvalSteps = pgTable("approval_steps", {
  id: uuid("id").primaryKey().defaultRandom(),
  requestId: uuid("request_id").notNull().references(() => approvalRequests.id, { onDelete: "cascade" }),
  stepNo: integer("step_no").notNull(),
  roleKey: text("role_key").notNull(),
  status: text("status").notNull().$type<"waiting" | "pending" | "approved" | "rejected" | "cancelled">(),
  decidedBy: uuid("decided_by").references(() => users.id),
  decidedAt: ts("decided_at"),
  comment: text("comment"),
  // Records which document revision the decision applied to.
  docRevision: integer("doc_revision").notNull(),
}, (t) => [
  unique("approval_steps_request_step_unique").on(t.requestId, t.stepNo),
  check("approval_steps_status_chk", sql`${t.status} in ('waiting','pending','approved','rejected','cancelled')`),
  check("approval_steps_reject_reason", sql`${t.status} <> 'rejected' or coalesce(length(trim(${t.comment})),0) > 0`),
]);

// ───────────────────────────── Material requests ─────────────────────────────

export type MrStatus = "draft" | "pending_approval" | "approved" | "rejected" | "cancelled" | "closed";

export const materialRequests = pgTable("material_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  number: text("number").notNull(),
  projectId: uuid("project_id").notNull().references(() => projects.id),
  siteId: uuid("site_id").references(() => sites.id),
  requiredDate: date("required_date", { mode: "string" }).notNull(),
  status: text("status").notNull().$type<MrStatus>(),
  revision: integer("revision").notNull().default(0),
  version: integer("version").notNull().default(1),
  purpose: text("purpose"),
  requestedBy: uuid("requested_by").notNull().references(() => users.id),
  submittedAt: ts("submitted_at"),
  approvedAt: ts("approved_at"),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  unique("material_requests_number_unique").on(t.number),
  index("material_requests_project_idx").on(t.projectId, t.status),
  check("material_requests_status_chk", sql`${t.status} in ('draft','pending_approval','approved','rejected','cancelled','closed')`),
]);

export const materialRequestLines = pgTable("material_request_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  materialRequestId: uuid("material_request_id").notNull().references(() => materialRequests.id, { onDelete: "cascade" }),
  lineNo: integer("line_no").notNull(),
  itemId: uuid("item_id").notNull().references(() => items.id),
  qty: qty("qty").notNull(), // base unit
  costCodeId: uuid("cost_code_id").notNull().references(() => costCodes.id),
  remarks: text("remarks"),
}, (t) => [
  unique("mr_lines_line_no_unique").on(t.materialRequestId, t.lineNo),
  check("mr_lines_qty_positive", sql`${t.qty} > 0`),
]);

/** Stock earmarked at a location for a specific material-request line. */
export const reservations = pgTable("reservations", {
  id: uuid("id").primaryKey().defaultRandom(),
  itemId: uuid("item_id").notNull().references(() => items.id),
  locationId: uuid("location_id").notNull().references(() => locations.id),
  mrLineId: uuid("mr_line_id").notNull().references(() => materialRequestLines.id),
  qty: qty("qty").notNull(),
  qtyConsumed: qty("qty_consumed").notNull().default("0"),
  status: text("status").notNull().$type<"active" | "consumed" | "released">(),
  source: text("source").notNull().$type<"manual" | "receipt">(),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: createdAt(),
}, (t) => [
  index("reservations_item_loc_idx").on(t.itemId, t.locationId, t.status),
  index("reservations_mr_line_idx").on(t.mrLineId),
  check("reservations_qty_positive", sql`${t.qty} > 0`),
  check("reservations_consumed_range", sql`${t.qtyConsumed} >= 0 and ${t.qtyConsumed} <= ${t.qty}`),
  check("reservations_status_chk", sql`${t.status} in ('active','consumed','released')`),
]);

// ───────────────────────────── Purchasing ─────────────────────────────

export type PoStatus =
  | "draft" | "pending_approval" | "approved" | "rejected" | "partially_received" | "received" | "closed" | "cancelled";

export const purchaseOrders = pgTable("purchase_orders", {
  id: uuid("id").primaryKey().defaultRandom(),
  number: text("number").notNull(),
  projectId: uuid("project_id").notNull().references(() => projects.id),
  supplierId: uuid("supplier_id").notNull().references(() => companies.id),
  deliveryLocationId: uuid("delivery_location_id").notNull().references(() => locations.id),
  status: text("status").notNull().$type<PoStatus>(),
  revision: integer("revision").notNull().default(0),
  version: integer("version").notNull().default(1),
  currency: text("currency").notNull().default("AED"),
  requiredDate: date("required_date", { mode: "string" }),
  promisedDate: date("promised_date", { mode: "string" }),
  paymentTerms: text("payment_terms"),
  supplierQuoteRef: text("supplier_quote_ref"),
  notes: text("notes"),
  subtotal: money("subtotal").notNull().default("0"),
  vatAmount: money("vat_amount").notNull().default("0"),
  total: money("total").notNull().default("0"),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  submittedAt: ts("submitted_at"),
  approvedAt: ts("approved_at"),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  unique("purchase_orders_number_unique").on(t.number),
  index("purchase_orders_project_idx").on(t.projectId, t.status),
  check("purchase_orders_status_chk", sql`${t.status} in ('draft','pending_approval','approved','rejected','partially_received','received','closed','cancelled')`),
]);

/**
 * VAT is chosen per line from a small code list; it is NOT applied blindly.
 * Rates are placeholders pending accountant validation (see docs/ASSUMPTIONS.md).
 */
export const purchaseOrderLines = pgTable("purchase_order_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  purchaseOrderId: uuid("purchase_order_id").notNull().references(() => purchaseOrders.id, { onDelete: "cascade" }),
  lineNo: integer("line_no").notNull(),
  itemId: uuid("item_id").notNull().references(() => items.id),
  mrLineId: uuid("mr_line_id").references(() => materialRequestLines.id),
  costCodeId: uuid("cost_code_id").notNull().references(() => costCodes.id),
  unitCode: text("unit_code").notNull().references(() => units.code),
  qty: qty("qty").notNull(), // in unit_code
  qtyBase: qty("qty_base").notNull(), // in item base unit
  unitPrice: rate("unit_price").notNull(), // per unit_code, excl. VAT
  vatCode: text("vat_code").notNull().$type<"SR" | "ZR" | "EX" | "OOS">(),
  vatRate: numeric("vat_rate", { precision: 5, scale: 2 }).notNull(),
  lineNet: money("line_net").notNull(),
  lineVat: money("line_vat").notNull(),
  qtyCancelledBase: qty("qty_cancelled_base").notNull().default("0"),
}, (t) => [
  unique("po_lines_line_no_unique").on(t.purchaseOrderId, t.lineNo),
  index("po_lines_mr_line_idx").on(t.mrLineId),
  check("po_lines_qty_positive", sql`${t.qty} > 0 and ${t.qtyBase} > 0`),
  check("po_lines_price_nonneg", sql`${t.unitPrice} >= 0`),
  check("po_lines_vat_code_chk", sql`${t.vatCode} in ('SR','ZR','EX','OOS')`),
  check("po_lines_cancel_range", sql`${t.qtyCancelledBase} >= 0 and ${t.qtyCancelledBase} <= ${t.qtyBase}`),
]);

// ───────────────────────────── Inventory ─────────────────────────────

export type StockStatus = "available" | "quarantine" | "rejected" | "in_transit" | "discrepancy";

/** Running balance per item/location/status. Never negative (CHECK). Updated only with ledger postings. */
export const stockBalances = pgTable("stock_balances", {
  itemId: uuid("item_id").notNull().references(() => items.id),
  locationId: uuid("location_id").notNull().references(() => locations.id),
  status: text("status").notNull().$type<StockStatus>(),
  qty: qty("qty").notNull().default("0"),
}, (t) => [
  primaryKey({ columns: [t.itemId, t.locationId, t.status] }),
  check("stock_balances_nonnegative", sql`${t.qty} >= 0`),
  check("stock_balances_status_chk", sql`${t.status} in ('available','quarantine','rejected','in_transit','discrepancy')`),
]);

/** Company-wide moving average cost per item (PROPOSED valuation method). */
export const itemValuations = pgTable("item_valuations", {
  itemId: uuid("item_id").primaryKey().references(() => items.id),
  avgUnitCost: rate("avg_unit_cost").notNull().default("0"),
  valuedQty: qty("valued_qty").notNull().default("0"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [check("item_valuations_nonneg", sql`${t.valuedQty} >= 0`)]);

export type MovementType =
  | "opening" | "receipt" | "receipt_rejected" | "issue" | "issue_return"
  | "transfer_dispatch" | "transfer_receipt" | "transfer_discrepancy" | "discrepancy_writeoff" | "discrepancy_found"
  | "adjustment" | "reversal";

/** Append-only stock ledger. Corrections are new rows (reversal/adjustment), never edits. */
export const stockMovements = pgTable("stock_movements", {
  id: uuid("id").primaryKey().defaultRandom(),
  seq: bigserial("seq", { mode: "number" }).notNull(),
  movementType: text("movement_type").notNull().$type<MovementType>(),
  itemId: uuid("item_id").notNull().references(() => items.id),
  locationId: uuid("location_id").notNull().references(() => locations.id),
  status: text("status").notNull().$type<StockStatus>(),
  qtyDelta: qty("qty_delta").notNull(), // signed, base unit
  unitCost: rate("unit_cost").notNull().default("0"),
  valueDelta: money("value_delta").notNull().default("0"),
  projectId: uuid("project_id").references(() => projects.id),
  costCodeId: uuid("cost_code_id").references(() => costCodes.id),
  sourceType: text("source_type").notNull(),
  sourceId: uuid("source_id").notNull(),
  sourceLineId: uuid("source_line_id"),
  sourceNumber: text("source_number").notNull(),
  movementDate: date("movement_date", { mode: "string" }).notNull(),
  postedAt: timestamp("posted_at", { withTimezone: true }).notNull().defaultNow(),
  postedBy: uuid("posted_by").notNull().references(() => users.id),
  note: text("note"),
}, (t) => [
  unique("stock_movements_seq_unique").on(t.seq),
  index("stock_movements_item_loc_idx").on(t.itemId, t.locationId),
  index("stock_movements_project_idx").on(t.projectId),
  index("stock_movements_source_idx").on(t.sourceType, t.sourceId),
  check("stock_movements_nonzero", sql`${t.qtyDelta} <> 0`),
]);

export const goodsReceipts = pgTable("goods_receipts", {
  id: uuid("id").primaryKey().defaultRandom(),
  number: text("number").notNull(),
  purchaseOrderId: uuid("purchase_order_id").notNull().references(() => purchaseOrders.id),
  projectId: uuid("project_id").notNull().references(() => projects.id),
  locationId: uuid("location_id").notNull().references(() => locations.id),
  deliveryNoteRef: text("delivery_note_ref"),
  receivedDate: date("received_date", { mode: "string" }).notNull(),
  receivedBy: uuid("received_by").notNull().references(() => users.id),
  notes: text("notes"),
  idempotencyKey: text("idempotency_key").notNull(),
  postedAt: timestamp("posted_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  unique("goods_receipts_number_unique").on(t.number),
  unique("goods_receipts_idem_unique").on(t.idempotencyKey),
  index("goods_receipts_po_idx").on(t.purchaseOrderId),
]);

export const goodsReceiptLines = pgTable("goods_receipt_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  goodsReceiptId: uuid("goods_receipt_id").notNull().references(() => goodsReceipts.id, { onDelete: "cascade" }),
  poLineId: uuid("po_line_id").notNull().references(() => purchaseOrderLines.id),
  itemId: uuid("item_id").notNull().references(() => items.id),
  qtyReceivedBase: qty("qty_received_base").notNull(),
  qtyAcceptedBase: qty("qty_accepted_base").notNull(),
  qtyRejectedBase: qty("qty_rejected_base").notNull(),
  rejectionReason: text("rejection_reason"),
  unitCostBase: rate("unit_cost_base").notNull(),
}, (t) => [
  index("grn_lines_po_line_idx").on(t.poLineId),
  check("grn_lines_split", sql`${t.qtyAcceptedBase} >= 0 and ${t.qtyRejectedBase} >= 0 and ${t.qtyAcceptedBase} + ${t.qtyRejectedBase} = ${t.qtyReceivedBase} and ${t.qtyReceivedBase} > 0`),
  check("grn_lines_reject_reason", sql`${t.qtyRejectedBase} = 0 or coalesce(length(trim(${t.rejectionReason})),0) > 0`),
]);

export const stockIssues = pgTable("stock_issues", {
  id: uuid("id").primaryKey().defaultRandom(),
  number: text("number").notNull(),
  projectId: uuid("project_id").notNull().references(() => projects.id),
  siteId: uuid("site_id").references(() => sites.id),
  locationId: uuid("location_id").notNull().references(() => locations.id),
  issuedTo: text("issued_to").notNull(),
  issueDate: date("issue_date", { mode: "string" }).notNull(),
  issuedBy: uuid("issued_by").notNull().references(() => users.id),
  notes: text("notes"),
  idempotencyKey: text("idempotency_key").notNull(),
  postedAt: timestamp("posted_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  unique("stock_issues_number_unique").on(t.number),
  unique("stock_issues_idem_unique").on(t.idempotencyKey),
  index("stock_issues_project_idx").on(t.projectId),
]);

export const stockIssueLines = pgTable("stock_issue_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  stockIssueId: uuid("stock_issue_id").notNull().references(() => stockIssues.id, { onDelete: "cascade" }),
  itemId: uuid("item_id").notNull().references(() => items.id),
  mrLineId: uuid("mr_line_id").references(() => materialRequestLines.id),
  costCodeId: uuid("cost_code_id").notNull().references(() => costCodes.id),
  qtyBase: qty("qty_base").notNull(),
  unitCost: rate("unit_cost").notNull(),
  value: money("value").notNull(),
}, (t) => [
  index("stock_issue_lines_mr_line_idx").on(t.mrLineId),
  check("stock_issue_lines_qty_positive", sql`${t.qtyBase} > 0`),
]);

export const stockTransfers = pgTable("stock_transfers", {
  id: uuid("id").primaryKey().defaultRandom(),
  number: text("number").notNull(),
  fromLocationId: uuid("from_location_id").notNull().references(() => locations.id),
  toLocationId: uuid("to_location_id").notNull().references(() => locations.id),
  status: text("status").notNull().$type<"in_transit" | "received" | "received_with_discrepancy">(),
  dispatchDate: date("dispatch_date", { mode: "string" }).notNull(),
  dispatchedBy: uuid("dispatched_by").notNull().references(() => users.id),
  receivedDate: date("received_date", { mode: "string" }),
  receivedBy: uuid("received_by").references(() => users.id),
  vehicleRef: text("vehicle_ref"),
  notes: text("notes"),
  idempotencyKey: text("idempotency_key").notNull(),
  receiveIdempotencyKey: text("receive_idempotency_key"),
  createdAt: createdAt(),
}, (t) => [
  unique("stock_transfers_number_unique").on(t.number),
  unique("stock_transfers_idem_unique").on(t.idempotencyKey),
  unique("stock_transfers_recv_idem_unique").on(t.receiveIdempotencyKey),
  check("stock_transfers_distinct", sql`${t.fromLocationId} <> ${t.toLocationId}`),
  check("stock_transfers_status_chk", sql`${t.status} in ('in_transit','received','received_with_discrepancy')`),
]);

export const stockTransferLines = pgTable("stock_transfer_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  stockTransferId: uuid("stock_transfer_id").notNull().references(() => stockTransfers.id, { onDelete: "cascade" }),
  itemId: uuid("item_id").notNull().references(() => items.id),
  // Optional: the material-request line this stock is being moved for (its reservation travels with it).
  mrLineId: uuid("mr_line_id").references(() => materialRequestLines.id),
  qtyDispatched: qty("qty_dispatched").notNull(),
  qtyReceived: qty("qty_received"),
  qtyDiscrepancy: qty("qty_discrepancy"),
  discrepancyStatus: text("discrepancy_status").notNull().default("none").$type<"none" | "open" | "written_off" | "found">(),
  discrepancyNote: text("discrepancy_note"),
  discrepancyResolvedBy: uuid("discrepancy_resolved_by").references(() => users.id),
  discrepancyResolvedAt: ts("discrepancy_resolved_at"),
}, (t) => [
  check("stl_qty_positive", sql`${t.qtyDispatched} > 0`),
  check("stl_received_range", sql`${t.qtyReceived} is null or (${t.qtyReceived} >= 0 and ${t.qtyReceived} + coalesce(${t.qtyDiscrepancy},0) = ${t.qtyDispatched})`),
  check("stl_discrepancy_status_chk", sql`${t.discrepancyStatus} in ('none','open','written_off','found')`),
]);

// ───────────────────────────── Project control ─────────────────────────────
// Submittals (shop drawings, material submittals, samples, mock-ups, method statements),
// daily site reports and progress updates. They feed the owner's overview.

export type SubmittalOutcome = "approved" | "approved_as_noted" | "revise_resubmit" | "rejected" | "for_information";
export type SubmittalStatus = "draft" | "with_consultant" | "revise_resubmit" | "rejected" | "approved" | "closed" | "cancelled";

/** Consultant review codes. Each consultant uses their own, so they are kept per project (A-27). */
export const submittalCodes = pgTable("submittal_codes", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  code: text("code").notNull(),
  label: text("label").notNull(),
  // What the code means for the contractor: whether the item may proceed or must be resubmitted.
  outcome: text("outcome").notNull().$type<SubmittalOutcome>(),
  sortOrder: integer("sort_order").notNull().default(0),
}, (t) => [
  unique("submittal_codes_project_code_unique").on(t.projectId, t.code),
  check("submittal_codes_outcome_chk", sql`${t.outcome} in ('approved','approved_as_noted','revise_resubmit','rejected','for_information')`),
]);

export const submittals = pgTable("submittals", {
  id: uuid("id").primaryKey().defaultRandom(),
  number: text("number").notNull(),
  projectId: uuid("project_id").notNull().references(() => projects.id),
  type: text("type").notNull().$type<"shop_drawing" | "material" | "sample" | "mockup" | "method_statement" | "other">(),
  title: text("title").notNull(),
  discipline: text("discipline").notNull(),
  specSection: text("spec_section"),
  area: text("area"),
  subcontractorId: uuid("subcontractor_id").references(() => companies.id),
  consultantId: uuid("consultant_id").references(() => companies.id),
  // Date by which approval is needed so that ordering and site work are not delayed.
  requiredBy: date("required_by", { mode: "string" }),
  status: text("status").notNull().$type<SubmittalStatus>(),
  currentRevision: integer("current_revision").notNull().default(0),
  version: integer("version").notNull().default(1),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  unique("submittals_number_unique").on(t.number),
  index("submittals_project_idx").on(t.projectId, t.status),
  check("submittals_type_chk", sql`${t.type} in ('shop_drawing','material','sample','mockup','method_statement','other')`),
  check("submittals_discipline_chk", sql`${t.discipline} in ('civil','structural','architectural','mechanical','electrical','plumbing','fire','landscape','other')`),
  check("submittals_status_chk", sql`${t.status} in ('draft','with_consultant','revise_resubmit','rejected','approved','closed','cancelled')`),
]);

/** Items a submittal covers. A PO for these items on the project needs the submittal approved (A-29). */
export const submittalItems = pgTable("submittal_items", {
  submittalId: uuid("submittal_id").notNull().references(() => submittals.id, { onDelete: "cascade" }),
  itemId: uuid("item_id").notNull().references(() => items.id),
}, (t) => [primaryKey({ columns: [t.submittalId, t.itemId] }), index("submittal_items_item_idx").on(t.itemId)]);

/** One row per time the submittal goes to the consultant; the consultant's response is recorded on it. */
export const submittalRevisions = pgTable("submittal_revisions", {
  id: uuid("id").primaryKey().defaultRandom(),
  submittalId: uuid("submittal_id").notNull().references(() => submittals.id, { onDelete: "cascade" }),
  revNo: integer("rev_no").notNull(),
  submittedDate: date("submitted_date", { mode: "string" }).notNull(),
  dueDate: date("due_date", { mode: "string" }).notNull(),
  transmittalRef: text("transmittal_ref"),
  notes: text("notes"),
  submittedBy: uuid("submitted_by").notNull().references(() => users.id),
  returnedDate: date("returned_date", { mode: "string" }),
  codeId: uuid("code_id").references(() => submittalCodes.id),
  outcome: text("outcome").$type<SubmittalOutcome>(),
  consultantComments: text("consultant_comments"),
  reviewerName: text("reviewer_name"),
  // Mock-ups and samples: the date the consultant inspected them on site.
  inspectionDate: date("inspection_date", { mode: "string" }),
  recordedBy: uuid("recorded_by").references(() => users.id),
  recordedAt: ts("recorded_at"),
}, (t) => [
  unique("submittal_revisions_rev_unique").on(t.submittalId, t.revNo),
  check("submittal_revisions_response_chk", sql`(${t.returnedDate} is null) = (${t.outcome} is null) and (${t.outcome} is null) = (${t.codeId} is null)`),
  check("submittal_revisions_dates_chk", sql`${t.dueDate} >= ${t.submittedDate} and (${t.returnedDate} is null or ${t.returnedDate} >= ${t.submittedDate})`),
]);

export const siteReports = pgTable("site_reports", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id),
  siteId: uuid("site_id").references(() => sites.id),
  reportDate: date("report_date", { mode: "string" }).notNull(),
  status: text("status").notNull().$type<"draft" | "submitted" | "reviewed" | "returned">(),
  weather: text("weather"),
  workDone: text("work_done").notNull().default(""),
  issues: text("issues"),
  // Main cause when work was held up that day; null = no delay.
  delayCause: text("delay_cause").$type<"consultant" | "client" | "subcontractor" | "material" | "labour" | "equipment" | "weather" | "authority" | "other">(),
  inspections: text("inspections"),
  visitors: text("visitors"),
  safetyIncidents: integer("safety_incidents").notNull().default(0),
  safetyNotes: text("safety_notes"),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  submittedAt: ts("submitted_at"),
  reviewedBy: uuid("reviewed_by").references(() => users.id),
  reviewedAt: ts("reviewed_at"),
  reviewComment: text("review_comment"),
  version: integer("version").notNull().default(1),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  // One report per site per day (a project without sites has one per day).
  uniqueIndex("site_reports_day_unique").on(t.projectId, sql`coalesce(${t.siteId}, '00000000-0000-0000-0000-000000000000'::uuid)`, t.reportDate),
  check("site_reports_status_chk", sql`${t.status} in ('draft','submitted','reviewed','returned')`),
  check("site_reports_delay_chk", sql`${t.delayCause} is null or ${t.delayCause} in ('consultant','client','subcontractor','material','labour','equipment','weather','authority','other')`),
  check("site_reports_incidents_chk", sql`${t.safetyIncidents} >= 0`),
]);

/** Manpower on site that day, by trade and company (null company = EDGE's own staff). */
export const siteReportManpower = pgTable("site_report_manpower", {
  id: uuid("id").primaryKey().defaultRandom(),
  siteReportId: uuid("site_report_id").notNull().references(() => siteReports.id, { onDelete: "cascade" }),
  trade: text("trade").notNull(),
  companyId: uuid("company_id").references(() => companies.id),
  headcount: integer("headcount").notNull(),
}, (t) => [check("site_report_manpower_headcount_chk", sql`${t.headcount} > 0`)]);

/** Weekly progress entered by the project manager. Kept as history: a new update never edits an old one. */
export const projectProgressUpdates = pgTable("project_progress_updates", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id),
  asOfDate: date("as_of_date", { mode: "string" }).notNull(),
  plannedPct: numeric("planned_pct", { precision: 5, scale: 2 }).notNull(),
  actualPct: numeric("actual_pct", { precision: 5, scale: 2 }).notNull(),
  forecastEndDate: date("forecast_end_date", { mode: "string" }),
  summary: text("summary"),
  risks: text("risks"),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: createdAt(),
}, (t) => [
  index("project_progress_project_idx").on(t.projectId, t.asOfDate),
  check("project_progress_pct_chk", sql`${t.plannedPct} between 0 and 100 and ${t.actualPct} between 0 and 100`),
]);

// ───────────────────────────── Drawings & RFIs ─────────────────────────────

export type DrawingPurpose = "tender" | "for_information" | "for_approval" | "for_construction" | "as_built";

/** Drawing register: one row per drawing number on a project; revisions below keep every issue. */
export const drawings = pgTable("drawings", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id),
  number: text("number").notNull(),
  title: text("title").notNull(),
  discipline: text("discipline").notNull(),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: createdAt(),
}, (t) => [
  unique("drawings_project_number_unique").on(t.projectId, t.number),
  check("drawings_discipline_chk", sql`${t.discipline} in ('civil','structural','architectural','mechanical','electrical','plumbing','fire','landscape','other')`),
]);

/** Every issued revision is kept (append-only). The newest construction issue is the one to build from. */
export const drawingRevisions = pgTable("drawing_revisions", {
  id: uuid("id").primaryKey().defaultRandom(),
  drawingId: uuid("drawing_id").notNull().references(() => drawings.id),
  revision: text("revision").notNull(),
  issueDate: date("issue_date", { mode: "string" }).notNull(),
  purpose: text("purpose").notNull().$type<DrawingPurpose>(),
  transmittalRef: text("transmittal_ref"),
  // Where the PDF is kept until file storage exists, e.g. a path on EDGE's file server.
  fileRef: text("file_ref"),
  // The PDF stored in the system (version 2); file_ref stays for paths on EDGE's file server.
  fileId: uuid("file_id").references((): AnyPgColumn => files.id),
  distribution: text("distribution"),
  notes: text("notes"),
  recordedBy: uuid("recorded_by").notNull().references(() => users.id),
  recordedAt: createdAt(),
}, (t) => [
  unique("drawing_revisions_rev_unique").on(t.drawingId, t.revision),
  index("drawing_revisions_drawing_idx").on(t.drawingId, t.issueDate),
  check("drawing_revisions_purpose_chk", sql`${t.purpose} in ('tender','for_information','for_approval','for_construction','as_built')`),
]);

export type RfiStatus = "draft" | "internal_review" | "returned" | "issued" | "responded" | "closed" | "cancelled";
export type Impact = "none" | "possible" | "yes";

export const rfis = pgTable("rfis", {
  id: uuid("id").primaryKey().defaultRandom(),
  number: text("number").notNull(),
  projectId: uuid("project_id").notNull().references(() => projects.id),
  discipline: text("discipline").notNull(),
  subject: text("subject").notNull(),
  question: text("question").notNull(),
  location: text("location"),
  drawingRevisionId: uuid("drawing_revision_id").references(() => drawingRevisions.id),
  boqRef: text("boq_ref"),
  // The site activity that cannot proceed until the RFI is answered.
  blockedActivity: text("blocked_activity"),
  originatorId: uuid("originator_id").notNull().references(() => users.id),
  originatorCompanyId: uuid("originator_company_id").references(() => companies.id),
  assigneeId: uuid("assignee_id").references(() => users.id),
  recipientCompanyId: uuid("recipient_company_id").references(() => companies.id),
  priority: text("priority").notNull().default("normal").$type<"low" | "normal" | "high" | "urgent">(),
  costImpact: text("cost_impact").notNull().default("none").$type<Impact>(),
  timeImpact: text("time_impact").notNull().default("none").$type<Impact>(),
  status: text("status").notNull().$type<RfiStatus>(),
  round: integer("round").notNull().default(0),
  issueDate: date("issue_date", { mode: "string" }),
  responseDueDate: date("response_due_date", { mode: "string" }),
  transmittalRef: text("transmittal_ref"),
  closedDate: date("closed_date", { mode: "string" }),
  closureNote: text("closure_note"),
  version: integer("version").notNull().default(1),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  unique("rfis_number_unique").on(t.number),
  index("rfis_project_idx").on(t.projectId, t.status),
  check("rfis_status_chk", sql`${t.status} in ('draft','internal_review','returned','issued','responded','closed','cancelled')`),
  check("rfis_priority_chk", sql`${t.priority} in ('low','normal','high','urgent')`),
  check("rfis_impact_chk", sql`${t.costImpact} in ('none','possible','yes') and ${t.timeImpact} in ('none','possible','yes')`),
  check("rfis_discipline_chk", sql`${t.discipline} in ('civil','structural','architectural','mechanical','electrical','plumbing','fire','landscape','other')`),
  check("rfis_dates_chk", sql`${t.responseDueDate} is null or ${t.issueDate} is null or ${t.responseDueDate} >= ${t.issueDate}`),
]);

/** Consultant responses as received (append-only). Recording a response never closes the RFI. */
export const rfiResponses = pgTable("rfi_responses", {
  id: uuid("id").primaryKey().defaultRandom(),
  rfiId: uuid("rfi_id").notNull().references(() => rfis.id),
  round: integer("round").notNull(),
  responseDate: date("response_date", { mode: "string" }).notNull(),
  responderName: text("responder_name"),
  reference: text("reference"),
  response: text("response").notNull(),
  recordedBy: uuid("recorded_by").notNull().references(() => users.id),
  recordedAt: createdAt(),
}, (t) => [index("rfi_responses_rfi_idx").on(t.rfiId)]);

/** Controlled transition history (append-only). */
export const rfiEvents = pgTable("rfi_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  rfiId: uuid("rfi_id").notNull().references(() => rfis.id),
  fromStatus: text("from_status"),
  toStatus: text("to_status").notNull(),
  note: text("note"),
  userId: uuid("user_id").notNull().references(() => users.id),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("rfi_events_rfi_idx").on(t.rfiId)]);

// ───────────────────────────── Contract, BOQ, budget and programme ─────────────────────────────

export type BoqStatus = "none" | "draft" | "confirmed";

/** The main contract with the client: one per project. Terms are recorded, never assumed (A-44). */
export const contracts = pgTable("contracts", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id),
  contractNo: text("contract_no").notNull(),
  title: text("title"),
  // Free text as written in the contract, e.g. "FIDIC 1999 Red Book (amended)", "Client bespoke".
  form: text("form"),
  signedDate: date("signed_date", { mode: "string" }),
  commencementDate: date("commencement_date", { mode: "string" }),
  completionDate: date("completion_date", { mode: "string" }),
  contractValue: money("contract_value").notNull(),
  retentionPct: numeric("retention_pct", { precision: 5, scale: 2 }).notNull().default("0"),
  retentionLimitPct: numeric("retention_limit_pct", { precision: 5, scale: 2 }),
  advancePct: numeric("advance_pct", { precision: 5, scale: 2 }).notNull().default("0"),
  ldPerDay: money("ld_per_day"),
  ldCapPct: numeric("ld_cap_pct", { precision: 5, scale: 2 }),
  defectsLiabilityMonths: integer("defects_liability_months"),
  paymentTermsDays: integer("payment_terms_days"),
  notes: text("notes"),
  boqStatus: text("boq_status").notNull().default("none").$type<BoqStatus>(),
  boqSourceName: text("boq_source_name"),
  boqConfirmedAt: ts("boq_confirmed_at"),
  boqConfirmedBy: uuid("boq_confirmed_by").references(() => users.id),
  boqConfirmNote: text("boq_confirm_note"),
  version: integer("version").notNull().default(1),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  unique("contracts_project_unique").on(t.projectId),
  check("contracts_boq_status_chk", sql`${t.boqStatus} in ('none','draft','confirmed')`),
  check("contracts_pct_chk", sql`${t.retentionPct} between 0 and 100 and ${t.advancePct} between 0 and 100 and coalesce(${t.retentionLimitPct}, 0) between 0 and 100 and coalesce(${t.ldCapPct}, 0) between 0 and 100`),
  check("contracts_value_chk", sql`${t.contractValue} >= 0 and coalesce(${t.ldPerDay}, 0) >= 0`),
  check("contracts_dates_chk", sql`${t.completionDate} is null or ${t.commencementDate} is null or ${t.completionDate} >= ${t.commencementDate}`),
]);

export type SecurityKind = "performance_bond" | "advance_payment_guarantee" | "retention_bond" | "car_insurance" | "third_party_insurance" | "workmen_compensation" | "professional_indemnity" | "other";

/** Bank guarantees and insurance policies under the contract, tracked for expiry. */
export const contractSecurities = pgTable("contract_securities", {
  id: uuid("id").primaryKey().defaultRandom(),
  contractId: uuid("contract_id").notNull().references(() => contracts.id),
  kind: text("kind").notNull().$type<SecurityKind>(),
  reference: text("reference").notNull(),
  issuer: text("issuer"),
  amount: money("amount"),
  issueDate: date("issue_date", { mode: "string" }),
  expiryDate: date("expiry_date", { mode: "string" }).notNull(),
  status: text("status").notNull().default("active").$type<"active" | "released">(),
  releasedDate: date("released_date", { mode: "string" }),
  notes: text("notes"),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: createdAt(),
}, (t) => [
  index("contract_securities_contract_idx").on(t.contractId),
  check("contract_securities_kind_chk", sql`${t.kind} in ('performance_bond','advance_payment_guarantee','retention_bond','car_insurance','third_party_insurance','workmen_compensation','professional_indemnity','other')`),
  check("contract_securities_status_chk", sql`${t.status} in ('active','released') and (${t.status} = 'released') = (${t.releasedDate} is not null)`),
  check("contract_securities_amount_chk", sql`coalesce(${t.amount}, 0) >= 0`),
]);

/**
 * Contract BOQ lines. While the BOQ is a draft it can be re-imported; once confirmed it is frozen by a
 * trigger and changes only through variations (next module).
 */
export const boqLines = pgTable("boq_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  contractId: uuid("contract_id").notNull().references(() => contracts.id),
  lineNo: integer("line_no").notNull(),
  kind: text("kind").notNull().$type<"heading" | "item" | "provisional_sum">(),
  ref: text("ref"),
  description: text("description").notNull(),
  unit: text("unit"),
  qty: qty("qty"),
  rate: rate("rate"),
  amount: money("amount"),
  costCodeId: uuid("cost_code_id").references(() => costCodes.id),
  // The heading the line sits under, for grouping and the bill summary.
  section: text("section"),
}, (t) => [
  unique("boq_lines_line_unique").on(t.contractId, t.lineNo),
  check("boq_lines_kind_chk", sql`${t.kind} in ('heading','item','provisional_sum')`),
  check("boq_lines_shape_chk", sql`(${t.kind} = 'heading' and ${t.amount} is null and ${t.qty} is null)
    or (${t.kind} = 'item' and ${t.unit} is not null and ${t.qty} > 0 and ${t.rate} >= 0 and ${t.amount} is not null)
    or (${t.kind} = 'provisional_sum' and ${t.amount} is not null and ${t.qty} is null)`),
]);

/** Quantity done to date on a BOQ item (cumulative), as measured on site. Append-only history. */
export const boqMeasurements = pgTable("boq_measurements", {
  id: uuid("id").primaryKey().defaultRandom(),
  boqLineId: uuid("boq_line_id").notNull().references(() => boqLines.id),
  asOfDate: date("as_of_date", { mode: "string" }).notNull(),
  qtyToDate: qty("qty_to_date").notNull(),
  remark: text("remark"),
  recordedBy: uuid("recorded_by").notNull().references(() => users.id),
  recordedAt: createdAt(),
}, (t) => [
  index("boq_measurements_line_idx").on(t.boqLineId, t.asOfDate),
  check("boq_measurements_qty_chk", sql`${t.qtyToDate} >= 0`),
]);

/** Cost budget per cost code (what EDGE expects to spend), compared with purchase commitments. */
export const projectBudgets = pgTable("project_budgets", {
  projectId: uuid("project_id").notNull().references(() => projects.id),
  costCodeId: uuid("cost_code_id").notNull().references(() => costCodes.id),
  amount: money("amount").notNull(),
  note: text("note"),
  updatedBy: uuid("updated_by").notNull().references(() => users.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.projectId, t.costCodeId] }), check("project_budgets_amount_chk", sql`${t.amount} >= 0`)]);

/** A programme baseline imported from P6 (or a CSV activity list). Older baselines are kept. */
export const programmeBaselines = pgTable("programme_baselines", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id),
  name: text("name").notNull(),
  source: text("source").notNull().$type<"p6_xer" | "csv">(),
  fileName: text("file_name"),
  p6ProjectCode: text("p6_project_code"),
  dataDate: date("data_date", { mode: "string" }),
  plannedStart: date("planned_start", { mode: "string" }).notNull(),
  plannedFinish: date("planned_finish", { mode: "string" }).notNull(),
  activityCount: integer("activity_count").notNull(),
  isCurrent: boolean("is_current").notNull().default(true),
  notes: text("notes"),
  importedBy: uuid("imported_by").notNull().references(() => users.id),
  importedAt: createdAt(),
}, (t) => [
  uniqueIndex("programme_baselines_current_unique").on(t.projectId).where(sql`${t.isCurrent}`),
  check("programme_baselines_source_chk", sql`${t.source} in ('p6_xer','csv')`),
]);

/** Activities of a baseline, as imported (append-only). */
export const programmeActivities = pgTable("programme_activities", {
  id: uuid("id").primaryKey().defaultRandom(),
  baselineId: uuid("baseline_id").notNull().references(() => programmeBaselines.id),
  sortOrder: integer("sort_order").notNull(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  wbsCode: text("wbs_code"),
  wbsName: text("wbs_name"),
  plannedStart: date("planned_start", { mode: "string" }).notNull(),
  plannedFinish: date("planned_finish", { mode: "string" }).notNull(),
  durationDays: integer("duration_days").notNull(),
  isMilestone: boolean("is_milestone").notNull().default(false),
  weight: numeric("weight", { precision: 18, scale: 4 }).notNull(),
}, (t) => [
  unique("programme_activities_code_unique").on(t.baselineId, t.code),
  check("programme_activities_dates_chk", sql`${t.plannedFinish} >= ${t.plannedStart}`),
  check("programme_activities_weight_chk", sql`${t.weight} >= 0`),
]);

/**
 * Progress on site per activity (replaces the site engineers' Excel). Keyed by the P6 activity ID so
 * it carries over when the programme is re-baselined. Append-only: the latest entry is the status.
 */
export const activityProgress = pgTable("activity_progress", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id),
  activityCode: text("activity_code").notNull(),
  asOfDate: date("as_of_date", { mode: "string" }).notNull(),
  pctComplete: numeric("pct_complete", { precision: 5, scale: 2 }).notNull(),
  actualStart: date("actual_start", { mode: "string" }),
  actualFinish: date("actual_finish", { mode: "string" }),
  remark: text("remark"),
  recordedBy: uuid("recorded_by").notNull().references(() => users.id),
  recordedAt: createdAt(),
}, (t) => [
  index("activity_progress_project_idx").on(t.projectId, t.activityCode, t.asOfDate),
  check("activity_progress_pct_chk", sql`${t.pctComplete} between 0 and 100`),
  check("activity_progress_dates_chk", sql`${t.actualFinish} is null or (${t.actualStart} is not null and ${t.actualFinish} >= ${t.actualStart})`),
]);


// ───────────────────────────── Version 2: coordination ─────────────────────────────

/** Files stored on EDGE's server (drawings, photos, documents). Content lives on disk under FILES_DIR. */
export const files = pgTable("files", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").references(() => projects.id),
  sha256: text("sha256").notNull(),
  originalName: text("original_name").notNull(),
  mime: text("mime").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  storageKey: text("storage_key").notNull(),
  uploadedBy: uuid("uploaded_by").notNull().references(() => users.id),
  uploadedAt: createdAt(),
}, (t) => [index("files_project_idx").on(t.projectId), check("files_size_chk", sql`${t.sizeBytes} > 0`)]);

/** Which record a file belongs to (a photo on a query, a drawing PDF on a revision...). */
export const fileLinks = pgTable("file_links", {
  fileId: uuid("file_id").notNull().references(() => files.id),
  entityType: text("entity_type").notNull(),
  entityId: uuid("entity_id").notNull(),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.fileId, t.entityType, t.entityId] }), index("file_links_entity_idx").on(t.entityType, t.entityId)]);

/** A drawing revision sent to a person (or a company contact) who must confirm receipt (A-49). */
export const drawingDistributions = pgTable("drawing_distributions", {
  id: uuid("id").primaryKey().defaultRandom(),
  revisionId: uuid("revision_id").notNull().references(() => drawingRevisions.id),
  recipientUserId: uuid("recipient_user_id").references(() => users.id),
  recipientCompanyId: uuid("recipient_company_id").references(() => companies.id),
  recipientName: text("recipient_name"),
  dueDate: date("due_date", { mode: "string" }).notNull(),
  sentBy: uuid("sent_by").notNull().references(() => users.id),
  sentAt: createdAt(),
  acknowledgedAt: ts("acknowledged_at"),
  acknowledgedBy: uuid("acknowledged_by").references(() => users.id),
  ackNote: text("ack_note"),
}, (t) => [
  index("drawing_distributions_rev_idx").on(t.revisionId),
  index("drawing_distributions_user_idx").on(t.recipientUserId),
  check("drawing_distributions_recipient_chk", sql`(${t.recipientUserId} is not null) <> (${t.recipientCompanyId} is not null)`),
  check("drawing_distributions_ack_chk", sql`(${t.acknowledgedAt} is null) = (${t.acknowledgedBy} is null)`),
]);

export type QueryStatus = "open" | "answered" | "closed" | "escalated" | "cancelled";

/** Questions from site to the office, design team or a subcontractor, with one owner and a due date (A-50). */
export const siteQueries = pgTable("site_queries", {
  id: uuid("id").primaryKey().defaultRandom(),
  number: text("number").notNull(),
  projectId: uuid("project_id").notNull().references(() => projects.id),
  discipline: text("discipline").notNull(),
  subject: text("subject").notNull(),
  question: text("question").notNull(),
  location: text("location"),
  blockedActivity: text("blocked_activity"),
  priority: text("priority").notNull().default("normal").$type<"normal" | "urgent">(),
  assigneeUserId: uuid("assignee_user_id").references(() => users.id),
  assigneeCompanyId: uuid("assignee_company_id").references(() => companies.id),
  dueDate: date("due_date", { mode: "string" }).notNull(),
  status: text("status").notNull().default("open").$type<QueryStatus>(),
  answer: text("answer"),
  answeredBy: uuid("answered_by").references(() => users.id),
  answeredAt: ts("answered_at"),
  rfiId: uuid("rfi_id").references(() => rfis.id),
  raisedBy: uuid("raised_by").notNull().references(() => users.id),
  closedAt: ts("closed_at"),
  version: integer("version").notNull().default(1),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  unique("site_queries_number_unique").on(t.number),
  index("site_queries_project_idx").on(t.projectId, t.status),
  check("site_queries_status_chk", sql`${t.status} in ('open','answered','closed','escalated','cancelled')`),
  check("site_queries_priority_chk", sql`${t.priority} in ('normal','urgent')`),
  check("site_queries_owner_chk", sql`(${t.assigneeUserId} is not null) <> (${t.assigneeCompanyId} is not null)`),
]);

/** Each step of a query (raised, answered, returned, closed...), kept as history (append-only). */
export const siteQueryEvents = pgTable("site_query_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  queryId: uuid("query_id").notNull().references(() => siteQueries.id),
  fromStatus: text("from_status"),
  toStatus: text("to_status").notNull(),
  note: text("note"),
  userId: uuid("user_id").notNull().references(() => users.id),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("site_query_events_query_idx").on(t.queryId)]);

export type MeetingType = "progress" | "coordination" | "design" | "safety" | "client" | "subcontractor" | "other";

/** Minutes of meeting. Once issued, the minutes are locked; actions keep moving (A-51). */
export const meetings = pgTable("meetings", {
  id: uuid("id").primaryKey().defaultRandom(),
  number: text("number").notNull(),
  projectId: uuid("project_id").notNull().references(() => projects.id),
  type: text("type").notNull().$type<MeetingType>(),
  title: text("title").notNull(),
  meetingDate: date("meeting_date", { mode: "string" }).notNull(),
  location: text("location"),
  attendees: text("attendees"),
  minutes: text("minutes").notNull().default(""),
  nextMeetingDate: date("next_meeting_date", { mode: "string" }),
  status: text("status").notNull().default("draft").$type<"draft" | "issued">(),
  issuedAt: ts("issued_at"),
  issuedBy: uuid("issued_by").references(() => users.id),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  version: integer("version").notNull().default(1),
  createdAt: createdAt(),
}, (t) => [
  unique("meetings_number_unique").on(t.number),
  index("meetings_project_idx").on(t.projectId, t.meetingDate),
  check("meetings_type_chk", sql`${t.type} in ('progress','coordination','design','safety','client','subcontractor','other')`),
  check("meetings_status_chk", sql`${t.status} in ('draft','issued')`),
]);

export type ActionStatus = "open" | "done" | "cancelled";

/** An action with one owner and a due date: from a meeting, or raised directly (A-51). */
export const actions = pgTable("actions", {
  id: uuid("id").primaryKey().defaultRandom(),
  number: text("number").notNull(),
  projectId: uuid("project_id").notNull().references(() => projects.id),
  meetingId: uuid("meeting_id").references(() => meetings.id),
  title: text("title").notNull(),
  details: text("details"),
  ownerUserId: uuid("owner_user_id").references(() => users.id),
  ownerCompanyId: uuid("owner_company_id").references(() => companies.id),
  dueDate: date("due_date", { mode: "string" }).notNull(),
  priority: text("priority").notNull().default("normal").$type<"normal" | "urgent">(),
  status: text("status").notNull().default("open").$type<ActionStatus>(),
  closeNote: text("close_note"),
  closedAt: ts("closed_at"),
  closedBy: uuid("closed_by").references(() => users.id),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  version: integer("version").notNull().default(1),
  createdAt: createdAt(),
}, (t) => [
  unique("actions_number_unique").on(t.number),
  index("actions_project_idx").on(t.projectId, t.status),
  index("actions_owner_idx").on(t.ownerUserId, t.status),
  check("actions_status_chk", sql`${t.status} in ('open','done','cancelled')`),
  check("actions_priority_chk", sql`${t.priority} in ('normal','urgent')`),
  check("actions_owner_chk", sql`(${t.ownerUserId} is not null) <> (${t.ownerCompanyId} is not null)`),
  check("actions_close_chk", sql`${t.status} = 'open' or ${t.closedAt} is not null`),
]);

/** Emails waiting to be sent through EDGE's own mail server. Sent rows are kept as a log. */
export const emailOutbox = pgTable("email_outbox", {
  id: uuid("id").primaryKey().defaultRandom(),
  toEmail: text("to_email").notNull(),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  kind: text("kind").notNull(),
  createdAt: createdAt(),
  sentAt: ts("sent_at"),
  attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"),
}, (t) => [index("email_outbox_pending_idx").on(t.sentAt, t.createdAt)]);

/** Second step of a sign-in: password accepted, code still needed. Only a hash of the token is stored. */
export const loginChallenges = pgTable("login_challenges", {
  tokenHash: text("token_hash").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: ts("expires_at").notNull(),
  attempts: integer("attempts").notNull().default(0),
});
