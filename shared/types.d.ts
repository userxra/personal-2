// API contract shared by client/ and server/. Types only (no runtime code),
// imported with `import type` from both apps.

/** Calendar date in the owner's local time zone, `YYYY-MM-DD`. */
export type LocalDate = string;

export type Role = 'user' | 'admin' | 'superadmin';

export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  disabled: boolean;
  createdAt: string;
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

// ---------------------------------------------------------------- Auth
export interface RegisterRequest {
  email: string;
  password: string;
  displayName: string;
}
export interface LoginRequest {
  email: string;
  password: string;
}
export interface AuthResponse {
  user: PublicUser;
}
export interface UpdateProfileRequest {
  displayName: string;
}
export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

// ---------------------------------------------------------------- Users (admin)
export interface UpdateUserRequest {
  role?: Role;
  disabled?: boolean;
}

// ---------------------------------------------------------------- Journal, Writing & Knowledge notes
/** Journal entries, longer writing and knowledge notes share one editor and API shape. */
export type EntryKind = 'journal' | 'writing' | 'note';

export type NoteType = 'note' | 'question' | 'belief' | 'quote' | 'decision';

/** Decision journal fields (notes of type `decision`); the body holds context and options. */
export interface DecisionMeta {
  madeOn: LocalDate | null;
  reasons: string;
  expected: string;
  /** When to look back and record what actually happened. */
  revisitOn: LocalDate | null;
  outcome: string;
  outcomeOn: LocalDate | null;
}

export interface Source {
  id: string;
  label: string;
  url: string | null;
}

/** One dated statement of where you stand on a belief. Earlier ones are never overwritten. */
export interface Perspective {
  id: string;
  date: LocalDate;
  position: string;
  reasons: string;
  influences: string;
  uncertainties: string;
}

/** Extra fields of knowledge notes (kind `note`). */
export interface NoteMeta {
  noteType: NoteType;
  topic: string | null;
  sources: Source[];
  /** Beliefs only; oldest first. */
  perspectives: Perspective[];
  /** Decisions only. */
  decision: DecisionMeta | null;
}

export interface NoteSummary {
  noteType: NoteType;
  topic: string | null;
  /** Date of the latest perspective (beliefs). */
  lastConsidered: LocalDate | null;
  /** Decisions: when to revisit, and whether the outcome is recorded. */
  revisitOn: LocalDate | null;
  decided: boolean;
}

/** AES-GCM ciphertext made in the browser with the vault key (base64); see lib/vaultCrypto.ts. */
export interface SealedBox {
  iv: string;
  data: string;
  /**
   * Id of the entries key that sealed it. Absent: sealed with the vault key (entries locked
   * before the entries key existed); those are re-sealed by the migration.
   */
  k?: string;
}

/** The entries key, encrypted in the browser with the vault key (base64). */
export interface EntryKeyInfo {
  keyId: string;
  iv: string;
  data: string;
  createdAt: string;
}

/** A device that can open encrypted entries with its PIN. */
export interface PinDevice {
  id: string;
  label: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface EnrollPinRequest {
  deviceId: string;
  /** Derived from the PIN on the device (with a salt only the device has); never the PIN. */
  verifier: string;
  keyId: string;
  label: string;
}

export interface UnlockPinRequest {
  deviceId: string;
  verifier: string;
}

/** Migration: the same entry and versions, re-sealed with the entries key. */
export interface ResealEntryRequest {
  rev: number;
  sealed: SealedBox;
  versions: { id: string; sealed: SealedBox }[];
}

/** What a locked entry's (or a locked version's) sealed box holds. */
export interface SealedEntryContent {
  body: string;
  tags: string[];
  wordCount: number;
  /** Versions only: the label given with "Keep this version". */
  label?: string | null;
}

export interface Entry {
  id: string;
  kind: EntryKind;
  title: string;
  /** Markdown. */
  body: string;
  /** Journal entries only. */
  date: LocalDate | null;
  tags: string[];
  pinned: boolean;
  archived: boolean;
  wordCount: number;
  /** Increments on every content save; used to detect edits from another device. */
  rev: number;
  createdAt: string;
  updatedAt: string;
  /** Knowledge notes only. */
  note: NoteMeta | null;
  /**
   * Locked with the PIN (journal and writing only): the text, tags and word count are in
   * `sealed`, encrypted in the browser; the server stores only the title in readable form,
   * and `body`/`tags` are empty.
   */
  locked: boolean;
  sealed: SealedBox | null;
}

export type EntrySummary = Omit<Entry, 'body' | 'note' | 'sealed'> & {
  excerpt: string;
  note: NoteSummary | null;
};
export type EntryMeta = Omit<Entry, 'body'>;

export interface CreateEntryRequest {
  title?: string;
  body?: string;
  date?: LocalDate;
  tags?: string[];
  noteType?: NoteType;
  topic?: string | null;
  sources?: Source[];
  /** Beliefs only. */
  perspectives?: Perspective[];
  /** Create it locked: the text never reaches the server readable (no `body` or `tags`). */
  sealed?: SealedBox;
  /** Locked entries: the files and folders its text links to (`document:<id>`, `folder:<id>`). */
  anchors?: string[];
}

export interface UpdateEntryRequest {
  /** The rev the edit was based on. Omit to overwrite unconditionally. */
  rev?: number;
  title?: string;
  body?: string;
  date?: LocalDate;
  tags?: string[];
  pinned?: boolean;
  archived?: boolean;
  noteType?: NoteType;
  topic?: string | null;
  sources?: Source[];
  perspectives?: Perspective[];
  decision?: DecisionMeta | null;
  /** Locked entries only, instead of `body` and `tags`. */
  sealed?: SealedBox;
  anchors?: string[];
}

/** Lock an existing entry: its text and every earlier version, encrypted in the browser. */
export interface LockEntryRequest {
  rev: number;
  sealed: SealedBox;
  anchors: string[];
  /** Every version that isn't sealed yet. */
  versions: { id: string; sealed: SealedBox }[];
}

/** Remove the lock: the text and every earlier version, decrypted in the browser. */
export interface UnlockEntryRequest {
  rev: number;
  body: string;
  tags: string[];
  versions: { id: string; body: string; tags: string[]; label: string | null }[];
}

/** details of a 409 EDIT_CONFLICT error */
export interface EditConflictDetails {
  current: Entry;
}

export interface TagCount {
  tag: string;
  count: number;
}

export interface TopicCount {
  topic: string;
  count: number;
}

// ---------------------------------------------------------------- Links
export type RefType =
  | 'journal'
  | 'writing'
  | 'note'
  | 'book'
  | 'project'
  | 'document'
  | 'folder'
  | 'task'
  | 'moneyIdea';

export interface Ref {
  type: RefType;
  id: string;
}

/** Something linked to the item being viewed, in either direction. */
export interface LinkedItem {
  ref: Ref;
  title: string;
  subtitle: string;
  /** `out`: this item links to it. `in`: it links to this item. */
  direction: 'out' | 'in';
}

export interface LinkRequest {
  from: Ref;
  to: Ref;
}

// ---------------------------------------------------------------- Projects & Tasks
export type TaskPriority = 'none' | 'low' | 'high';
export type TaskStatus = 'open' | 'done';

export interface Subtask {
  id: string;
  title: string;
  done: boolean;
}

export interface Task {
  id: string;
  title: string;
  notes: string;
  /** A real deadline. Tasks without one are never overdue. */
  dueDate: LocalDate | null;
  /** "I want to work on this on that day" — not a deadline. */
  plannedDate: LocalDate | null;
  priority: TaskPriority;
  subtasks: Subtask[];
  status: TaskStatus;
  completedAt: string | null;
  projectId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateTaskRequest {
  title: string;
  notes?: string;
  dueDate?: LocalDate | null;
  plannedDate?: LocalDate | null;
  priority?: TaskPriority;
  projectId?: string | null;
}

export type UpdateTaskRequest = Partial<
  Pick<
    Task,
    'title' | 'notes' | 'dueDate' | 'plannedDate' | 'priority' | 'subtasks' | 'status' | 'projectId'
  >
>;

export type ProjectStatus = 'active' | 'paused' | 'done';

export interface Milestone {
  id: string;
  title: string;
  date: LocalDate | null;
  done: boolean;
}

export interface Project {
  id: string;
  name: string;
  /** One line: what finishing it looks like, or why it matters. */
  goal: string;
  /** Markdown: what it is, notes, what you've learned. */
  description: string;
  status: ProjectStatus;
  targetDate: LocalDate | null;
  milestones: Milestone[];
  createdAt: string;
  updatedAt: string;
}

export type CreateProjectRequest = Pick<Project, 'name'> &
  Partial<Pick<Project, 'goal' | 'description' | 'status' | 'targetDate'>>;
export type UpdateProjectRequest = Partial<
  Pick<Project, 'name' | 'goal' | 'description' | 'status' | 'targetDate' | 'milestones'>
>;
/** Project id → how many tasks it has, open and done (progress = total − open). */
export type ProjectTaskCounts = Record<string, number>;

// ---------------------------------------------------------------- Library: books
export type BookStatus = 'want' | 'reading' | 'finished' | 'paused';

export interface Quote {
  id: string;
  text: string;
  page: string | null;
  note: string;
}

export interface Book {
  id: string;
  title: string;
  author: string;
  status: BookStatus;
  /** 1–5, optional. */
  rating: number | null;
  startedOn: LocalDate | null;
  finishedOn: LocalDate | null;
  /** Markdown. */
  notes: string;
  quotes: Quote[];
  createdAt: string;
  updatedAt: string;
}

export type BookSummary = Omit<Book, 'notes' | 'quotes'> & { quoteCount: number };

export type CreateBookRequest = Pick<Book, 'title'> & Partial<Pick<Book, 'author' | 'status'>>;
export type UpdateBookRequest = Partial<
  Pick<
    Book,
    'title' | 'author' | 'status' | 'rating' | 'startedOn' | 'finishedOn' | 'notes' | 'quotes'
  >
>;

// ---------------------------------------------------------------- Library: documents
export interface DocumentFile {
  id: string;
  name: string;
  mime: string;
  size: number;
  /** The folder it sits in; null means the top level of Documents. */
  folderId: string | null;
  tags: string[];
  favorite: boolean;
  hasThumb: boolean;
  /** Images, PDFs, plain text, audio and video can be shown in the browser. */
  previewable: boolean;
  createdAt: string;
  updatedAt: string;
}

export type UpdateDocumentRequest = Partial<
  Pick<DocumentFile, 'name' | 'folderId' | 'tags' | 'favorite'>
>;

/** A Documents folder. Folders nest through `parentId` (null = top level). */
export interface DocumentFolder {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: string;
  updatedAt: string;
  /**
   * A folder the site manages for something else (a "managed" folder): `entries` (the top
   * "Entries" folder), `entries:<kind>` (its Journal, Writing and Ideas folders), `<kind>:<entry
   * id>` (one entry's attachments), `miniapps` (the top "AppData" folder) or `miniapps:<app id>`
   * (one miniapp's files). Documents can't rename, move or delete them or put anything in them,
   * and the files in an entry's or app's own folder are changed only from there. Null otherwise.
   */
  reservedFor: string | null;
}

/** Files uploaded into an entry: they live in its own folder in Documents. */
export interface EntryAttachments {
  /** The entry's folder (Entries / Journal / <title>), null until the first upload. */
  folder: DocumentFolder | null;
  /** Oldest first (the order they were attached). */
  items: DocumentFile[];
  /** What one entry may hold. */
  limits: { files: number; bytes: number; fileBytes: number };
}

export interface CreateFolderRequest {
  name: string;
  parentId: string | null;
}
export type UpdateFolderRequest = Partial<CreateFolderRequest>;

/** Files and folders acted on together (bulk move / delete). */
export interface LibrarySelection {
  fileIds: string[];
  folderIds: string[];
}

export interface MoveItemsRequest extends LibrarySelection {
  /** Destination folder; null = top level. */
  targetId: string | null;
}

/** Stored bytes and files per folder, counted through every level below it. */
/** What files are, for the storage page. */
export type StorageFileType =
  'images' | 'videos' | 'audio' | 'pdf' | 'office' | 'text' | 'archives' | 'other';

/** Bytes and files against an allowance. */
export interface StorageAllowance {
  bytes: number;
  files: number;
  quota: number;
}

/** GET /api/documents/storage: what the owner's own files take up, and where. */
export interface DocumentStorage {
  /** The owner's own files (managed folders not counted), against the role's allowance. */
  documents: StorageAllowance;
  /** Entry attachments together, against their own allowance. */
  entries: StorageAllowance;
  /** Miniapps' files together, against the all-apps limit. */
  miniapps: StorageAllowance;
  /** Own files at the top level, in no folder. */
  topLevel: { bytes: number; files: number };
  /** Own files per folder, through every level, keyed by folder id (managed folders absent). */
  folders: Record<string, { bytes: number; files: number }>;
  /** Own files by type, largest types not sorted (the client sorts). */
  types: { type: StorageFileType; bytes: number; files: number }[];
  /** Up to 25 of the largest own files, largest first. */
  largest: DocumentFile[];
}

export interface FolderSizes {
  /** Keyed by folder id; folders with nothing inside are absent. */
  folders: Record<string, { bytes: number; files: number }>;
  /** All documents. */
  total: { bytes: number; files: number };
  /** The owner's own files (managed folders left out), against their allowance. */
  own: StorageAllowance;
}

/** What sits inside some folders, counted through every level below them. */
export interface FolderUsage {
  files: number;
  folders: number;
}

// ---------------------------------------------------------------- Money: income
export type IncomeStatus = 'received' | 'pending';

export interface IncomeEntry {
  id: string;
  date: LocalDate;
  source: string;
  /** Integer in the currency's minor unit (cents). */
  amountMinor: number;
  /** ISO 4217, e.g. EUR. */
  currency: string;
  description: string;
  status: IncomeStatus;
  createdAt: string;
  updatedAt: string;
}

export type CreateIncomeRequest = Pick<
  IncomeEntry,
  'date' | 'source' | 'amountMinor' | 'currency'
> &
  Partial<Pick<IncomeEntry, 'description' | 'status'>>;
export type UpdateIncomeRequest = Partial<CreateIncomeRequest>;

export interface MonthCurrencyTotals {
  received: number;
  pending: number;
  /** Received amounts by source key. */
  sources: Record<string, number>;
}

/** Running totals kept up to date on every change: one read for every summary view. */
export interface IncomeSummary {
  /** `YYYY-MM` → currency → totals (minor units). */
  months: Record<string, Record<string, MonthCurrencyTotals>>;
  /** source key → display label */
  sourceLabels: Record<string, string>;
}

// ---------------------------------------------------------------- Quick Capture / Inbox
/** Optional hint chosen while capturing. `task` and `journal` are filed right away. */
export type CaptureKind = 'note' | 'idea' | 'task' | 'journal';

export interface Capture {
  id: string;
  text: string;
  kind: 'note' | 'idea' | null;
  createdAt: string;
}

export interface CaptureRequest {
  text: string;
  kind?: CaptureKind;
  /** Needed to file into "today's" journal entry in the owner's time zone. */
  localDate: LocalDate;
  /** `HH:mm`, used as a small timestamp when appending to the journal. */
  localTime: string;
}

export type CaptureDestination = 'inbox' | 'task' | 'journal' | 'writing' | 'note';

export interface CaptureResult {
  destination: CaptureDestination;
  id: string;
}

export interface ConvertCaptureRequest {
  to: 'task' | 'journal' | 'writing' | 'note';
  localDate: LocalDate;
  localTime: string;
}

// ---------------------------------------------------------------- Search
export type SearchType =
  | 'journal'
  | 'writing'
  | 'note'
  | 'task'
  | 'capture'
  | 'book'
  | 'project'
  | 'document'
  | 'folder'
  | 'income'
  | 'expense'
  | 'moneyIdea'
  | 'moment';

export interface SearchResult {
  type: SearchType;
  id: string;
  title: string;
  snippet: string;
  /** Journal/income date, or last update for other types. */
  date: string;
}

// ---------------------------------------------------------------- Home & preferences
export interface AddedItem {
  ref: Ref;
  title: string;
  subtitle: string;
  createdAt: string;
}

export interface HomeData {
  /** Recently edited writing and notes ("Continue"). */
  recent: EntrySummary[];
  /** Recently added books, documents and projects. */
  added: AddedItem[];
  inboxCount: number;
  /** Journal entries and notes from this date in earlier years. */
  onThisDay: OnThisDayItem[];
  /** Decisions whose revisit date has come, without a recorded outcome. */
  toRevisit: EntrySummary[];
}

export interface OnThisDayItem {
  ref: Ref;
  title: string;
  excerpt: string;
  /** The original date (LocalDate). */
  date: LocalDate;
}

export interface Prefs {
  focusLine: string;
  showPrompts: boolean;
  promptDismissedOn: LocalDate | null;
  writingFont: 'serif' | 'sans';
  /** Default currency for new income and summaries. */
  baseCurrency: string;
  /** Occasionally show something written on this date in an earlier year. */
  showOnThisDay: boolean;
}

// ---------------------------------------------------------------- Server-Sent Events
export type ChangedEntity =
  | 'journal'
  | 'writing'
  | 'note'
  | 'task'
  | 'inbox'
  | 'prefs'
  | 'book'
  | 'project'
  | 'document'
  | 'income'
  | 'link'
  | 'expense'
  | 'subscription'
  | 'moneyIdea'
  | 'review'
  | 'moment'
  | 'vault'
  | 'miniapp';

export interface ServerEvent {
  type: 'changed';
  entity: ChangedEntity;
  id?: string;
  /** X-Client-Id of the tab that made the change, so it can ignore its own echo. */
  origin?: string;
}

// ---------------------------------------------------------------- Money: money-making ideas
export type MoneyIdeaStatus = 'idea' | 'testing' | 'running' | 'dropped';

/** One thing tried while testing an idea. Kept forever, also after the idea is dropped. */
export interface Experiment {
  id: string;
  date: LocalDate;
  tried: string;
  outcome: string;
  lessons: string;
  /** Optional effort, in hours. */
  hours: number | null;
  /** Optional money spent (a note only; real costs go to Expenses). */
  spentMinor: number | null;
  currency: string | null;
}

export interface MoneyIdea {
  id: string;
  name: string;
  description: string;
  whyItMightWork: string;
  nextStep: string;
  status: MoneyIdeaStatus;
  /** What was tried, what happened, what was learned (Markdown). */
  notes: string;
  /** Optional totals noted by hand, in addition to experiments. */
  hours: number | null;
  spentMinor: number | null;
  currency: string | null;
  experiments: Experiment[];
  /** Project this idea became or belongs to. */
  projectId: string | null;
  /** Income source keys that come from this idea (totals are read from the income summary). */
  incomeSources: string[];
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export type MoneyIdeaSummary = Omit<
  MoneyIdea,
  'notes' | 'experiments' | 'description' | 'whyItMightWork'
> & {
  experimentCount: number;
};

export type CreateMoneyIdeaRequest = Pick<MoneyIdea, 'name'> & Partial<Pick<MoneyIdea, 'status'>>;
export type UpdateMoneyIdeaRequest = Partial<Omit<MoneyIdea, 'id' | 'createdAt' | 'updatedAt'>>;

// ---------------------------------------------------------------- Money: expenses & subscriptions
export interface Expense {
  id: string;
  date: LocalDate;
  amountMinor: number;
  currency: string;
  category: string;
  description: string;
  /** Optional connections, so an idea or project can show its real costs. */
  moneyIdeaId: string | null;
  projectId: string | null;
  /** Set when recorded from a subscription renewal. */
  subscriptionId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type CreateExpenseRequest = Pick<Expense, 'date' | 'amountMinor' | 'currency'> &
  Partial<
    Pick<Expense, 'category' | 'description' | 'moneyIdeaId' | 'projectId' | 'subscriptionId'>
  >;
export type UpdateExpenseRequest = Partial<CreateExpenseRequest>;

export type Frequency = 'weekly' | 'monthly' | 'quarterly' | 'yearly';

/** A recurring cost. Its amounts are projections until a payment is recorded as an expense. */
export interface Subscription {
  id: string;
  name: string;
  amountMinor: number;
  currency: string;
  frequency: Frequency;
  nextRenewal: LocalDate | null;
  category: string;
  notes: string;
  active: boolean;
  moneyIdeaId: string | null;
  projectId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type CreateSubscriptionRequest = Pick<
  Subscription,
  'name' | 'amountMinor' | 'currency' | 'frequency'
> &
  Partial<Pick<Subscription, 'nextRenewal' | 'category' | 'notes' | 'moneyIdeaId' | 'projectId'>>;
export type UpdateSubscriptionRequest = Partial<
  CreateSubscriptionRequest & Pick<Subscription, 'active'>
>;

export interface ExpenseSummary {
  /** `YYYY-MM` → currency → { total, categories: { [categoryKey]: amount } } (minor units). */
  months: Record<string, Record<string, { total: number; categories: Record<string, number> }>>;
  categoryLabels: Record<string, string>;
}

// ---------------------------------------------------------------- Version history
export interface EntryVersionSummary {
  id: string;
  entryId: string;
  kind: EntryKind;
  title: string;
  wordCount: number;
  /** When this text was current (the entry's updatedAt at the time). */
  savedAt: string;
  /** Set when saved by hand ("Keep this version"). */
  label: string | null;
}

export interface EntryVersion extends EntryVersionSummary {
  body: string;
  tags: string[];
  /** Set when the version is encrypted (a locked entry's history); body and tags are empty. */
  sealed: SealedBox | null;
}

// ---------------------------------------------------------------- Weekly review
export interface WeeklyReviewAnswers {
  happened: string;
  learned: string;
  accomplished: string;
  work: string;
  focus: string;
}

export interface WeeklyReview {
  /** Monday of the week (LocalDate). */
  weekStart: LocalDate;
  answers: WeeklyReviewAnswers;
  createdAt: string;
  updatedAt: string;
}

/** What the app already knows about a week, offered as a starting point. */
export interface WeekContext {
  tasksDone: { id: string; title: string }[];
  journal: { id: string; title: string; date: LocalDate }[];
  notes: { id: string; title: string; noteType: NoteType }[];
  perspectives: { noteId: string; title: string }[];
  income: Record<string, number>;
  expenses: Record<string, number>;
}

// ---------------------------------------------------------------- Life timeline
export interface Moment {
  id: string;
  date: LocalDate;
  title: string;
  description: string;
  /** Optional item this moment points to (a journal entry, project…). */
  ref: Ref | null;
  createdAt: string;
  updatedAt: string;
}

export type CreateMomentRequest = Pick<Moment, 'date' | 'title'> &
  Partial<Pick<Moment, 'description' | 'ref'>>;
export type UpdateMomentRequest = Partial<CreateMomentRequest>;

// ---------------------------------------------------------------- Private Vault (end-to-end encrypted)
/**
 * Key material for the vault. The vault key is random and only ever leaves the browser wrapped
 * (AES-GCM) with a key derived from the vault passphrase (PBKDF2-SHA-256). The server cannot
 * decrypt anything in the vault.
 */
export interface VaultMeta {
  version: 1;
  /** base64 */
  salt: string;
  iterations: number;
  /** base64 AES-GCM ciphertext of the raw vault key */
  wrappedKey: string;
  /** base64 IV used to wrap the key */
  wrapIv: string;
  createdAt: string;
  updatedAt: string;
}

export type VaultMetaInput = Pick<VaultMeta, 'salt' | 'iterations' | 'wrappedKey' | 'wrapIv'>;

/** An encrypted item. Everything about it, including its kind and title, is inside `data`. */
export interface VaultItem {
  id: string;
  /** base64 */
  iv: string;
  /** base64 AES-GCM ciphertext of the item's JSON */
  data: string;
  createdAt: string;
  updatedAt: string;
}

export interface VaultItemInput {
  iv: string;
  data: string;
  /** For updates: the updatedAt the edit was based on (detects edits from another device). */
  expectedUpdatedAt?: string;
}

// ---------------------------------------------------------------- Profile & lifetime statistics
/** Things counted on the profile. Each item is counted once, in the collection it lives in. */
export type ContentStatKey =
  | 'journal'
  | 'writing'
  | 'note'
  | 'review'
  | 'moment'
  | 'project'
  | 'task'
  | 'book'
  | 'document'
  | 'moneyIdea'
  | 'income'
  | 'expense'
  | 'subscription';

export interface ContentStat {
  key: ContentStatKey;
  count: number;
}

/** Where written text is counted (titles and names never are). */
export type WritingStatKey =
  'journal' | 'writing' | 'note' | 'review' | 'moment' | 'book' | 'project' | 'moneyIdea';

export interface WritingStat {
  key: WritingStatKey;
  words: number;
  /** Characters, not counting spaces and line breaks. */
  chars: number;
  /** Items with any text in them. */
  items: number;
}

export interface ActivityMonth {
  /** `YYYY-MM`, by the browser's local date. */
  month: string;
  seconds: number;
  days: number;
  /** Time and visits per section that month (only sections with time). */
  sections: { section: UsageSection; seconds: number; visits: number }[];
  actions: ActionCount[];
}

/** Time the site was open in a visible tab, recorded since this feature existed. */
export interface ActivityStats {
  totalSeconds: number;
  /** Distinct local calendar days with any recorded time. */
  days: number;
  /** Stretches of use separated by at least 30 minutes without a visible tab. */
  sessions: number;
  longestSessionSeconds: number;
  /** When recording started; null until the first minute is recorded. */
  firstActiveAt: string | null;
  lastActiveAt: string | null;
  /** Newest first. */
  months: ActivityMonth[];
  /** All-time time and visits per section (sections with any time), most time first. */
  sections: SectionUsage[];
  /** When time started being recorded per section; null until then. */
  sectionsSince: string | null;
  /** All-time counts of meaningful actions (only those that happened). */
  actions: ActionCount[];
}

/**
 * A part of the site whose time is recorded on its own, from the address shown (see
 * `client/src/lib/sections.ts`). Dialogs, panels and query strings never make a section. The
 * Private Vault is not one: no time, visit or action there is recorded at all.
 */
export type UsageSection =
  | 'home'
  | 'inbox'
  | 'journal'
  | 'writing'
  | 'thinking'
  | 'reviews'
  | 'timeline'
  | 'ideas'
  | 'money'
  | 'expenses'
  | 'moneyIdeas'
  | 'tasks'
  | 'projects'
  | 'library'
  | 'documents'
  | 'miniapps'
  | 'profile'
  | 'settings'
  | 'other';

export interface SectionUsage {
  section: UsageSection;
  seconds: number;
  /** Arrivals in the section (see `ActivityBeat.visit`). */
  visits: number;
  /** End of the latest recorded time there. */
  lastAt: string | null;
}

/**
 * Meaningful things done, counted when they succeed on the server. Each item counts at most
 * once per action per day ("edited" = items changed that day, not saves), and an item edited on
 * the day it was created counts only as created.
 */
export type UsageAction =
  | 'capture.created'
  | 'capture.filed'
  | 'journal.created'
  | 'journal.edited'
  | 'writing.created'
  | 'writing.edited'
  | 'note.created'
  | 'note.edited'
  | 'review.created'
  | 'review.edited'
  | 'moment.created'
  | 'project.created'
  | 'project.edited'
  | 'task.created'
  | 'task.completed'
  | 'book.created'
  | 'book.edited'
  | 'document.uploaded'
  | 'document.organized'
  | 'folder.created'
  | 'income.created'
  | 'expense.created'
  | 'subscription.created'
  | 'subscription.paid'
  | 'moneyIdea.created'
  | 'moneyIdea.edited'
  | 'link.created';

export interface ActionCount {
  action: UsageAction;
  count: number;
}

/** One local day of recorded use. Days with nothing recorded are left out. */
export interface UsageDay {
  /** Local date (of the device for time, of the request for actions). */
  date: LocalDate;
  seconds: number;
  sessions: number;
  /** Time recorded before sections were tracked is in `seconds` but in no section. */
  sections: { section: UsageSection; seconds: number; visits: number }[];
  actions: ActionCount[];
}

export interface UsageRange {
  from: LocalDate;
  to: LocalDate;
  days: UsageDay[];
}

export interface ProfileStats {
  /** When the account was created. */
  memberSince: string;
  activity: ActivityStats;
  content: {
    items: ContentStat[];
    /** Sum of `items` (every item once). */
    total: number;
    /** Knowledge notes by type; together they are the `note` count. */
    noteTypes: { type: NoteType; count: number }[];
    tasksDone: number;
    documentBytes: number;
    folders: number;
  };
  writing: {
    words: number;
    chars: number;
    /** Journal entries, writings, notes, weekly reviews and moments with any text. */
    entries: number;
    items: WritingStat[];
  };
}

/** One continuous stretch during which a tab of the site was visible. */
export interface ActivityBeat {
  /** Random id; a stretch sent more than once is counted once. */
  id: string;
  seconds: number;
  /** How many seconds ago (by the browser's clock) the stretch ended. */
  ago: number;
  /** The browser's local date when the stretch ended. */
  date: LocalDate;
  /** The section on screen the whole stretch (absent from tabs older than section tracking). */
  section?: UsageSection;
  /**
   * The stretch begins a visit: the section was entered from another one, or the site was
   * back in view after 30 minutes or more. Reloading, opening another tab of the same section
   * or switching back to this tab soon after never does.
   */
  visit?: boolean;
  /**
   * Only in the `miniapps` section: where in it (see `MiniappPlace`). The profile shows the
   * section as a whole; this detail is only for miniapps granted `system.usage.miniapps`.
   */
  place?: MiniappPlace;
  /** The stretch begins a visit to `place` (arriving there from anywhere else). */
  placeVisit?: boolean;
}

/**
 * A place in the miniapps area: `screen` (the icons), `store`, `store:<app>` (an app's Store
 * page), `wallpaper`, `review`, `review:<app>`, `app:<app>` (inside an app) and
 * `app:<app>:<view>` (a part of an app that names itself with the toolkit's `useView`).
 */
export type MiniappPlace = string;

/** Time and visits recorded in one place of the miniapps area. */
export interface MiniappPlaceUsage {
  place: MiniappPlace;
  seconds: number;
  visits: number;
  lastAt: string | null;
}

/** Time in the miniapps area by place: all time, and day by day for a range. */
export interface MiniappUsage {
  /** When places started being recorded; null until then. */
  since: string | null;
  totals: MiniappPlaceUsage[];
  from: LocalDate;
  to: LocalDate;
  days: { date: LocalDate; places: { place: MiniappPlace; seconds: number; visits: number }[] }[];
}

export interface ActivityRequest {
  beats: ActivityBeat[];
}

// ---------------------------------------------------------------- Miniapps
/** The miniapps screen's background: a built-in template, or an uploaded picture. */
/**
 * The miniapps screen's background: a built-in template, one of the owner's pictures (a file in
 * Documents / AppData / wallpaper), or the single picture of the first wallpaper version
 * (`image`, still shown until the owner deletes it).
 */
export type MiniappWallpaper =
  | { kind: 'template'; id: string }
  | { kind: 'file'; id: string }
  | { kind: 'image'; version: string };

/** The owner's own wallpaper pictures. */
export interface MiniappWallpapers {
  /** Oldest first. */
  items: DocumentFile[];
  /** The picture from the first wallpaper version, if it is still there. */
  legacy: { version: string } | null;
  /** At most this many pictures (the legacy one counts). */
  limit: number;
}

/** What miniapps may keep in Documents (bytes are stored sizes). */
export interface MiniappFileLimits {
  /** Files one app may keep. */
  files: number;
  /** Bytes one app may keep. */
  bytes: number;
  /** Bytes one upload may have. */
  fileBytes: number;
  /** Bytes all miniapps together may keep. */
  allBytes: number;
}

/** One miniapp's files (Documents / AppData / <app id>). */
export interface MiniappFiles {
  /** Oldest first. */
  items: DocumentFile[];
  used: { files: number; bytes: number };
  /** Bytes all miniapps keep together. */
  allUsed: number;
  limits: MiniappFileLimits;
}

/**
 * `documents.read`: one folder of the owner's own Documents, read only. Managed folders (entries,
 * miniapps) and everything inside them are never listed.
 */
export interface MiniappDocuments {
  /** `all`: every own file (`documents.all`); `picked`: only what the owner picked. */
  scope: 'all' | 'picked';
  /** The folder listed (null: the top level, or for `picked` everything picked). */
  folder: { id: string; name: string } | null;
  /** From the top level down to `folder`'s parent. */
  path: { id: string; name: string }[];
  /** Folders directly inside, by name. */
  folders: { id: string; name: string }[];
  /** Files directly inside, newest first. */
  files: DocumentFile[];
}

/**
 * What miniapps keep (Settings and Storage apps, `system.storage`): each app's saved data and
 * files, against their limits. Nothing outside the miniapps area (Documents' own files and entry
 * attachments are shown by Documents itself).
 */
export interface StorageInfo {
  /** All miniapps together. `fileBytes` counts against `limits.allBytes`. */
  total: { dataBytes: number; fileBytes: number; files: number };
  /** Per miniapp, largest first. `wallpaper` is the screen's own pictures. */
  apps: { id: string; dataBytes: number; fileBytes: number; files: number }[];
  /** File limits, wallpaper pictures, and one app's saved data (bytes of JSON). */
  limits: MiniappFileLimits & { wallpapers: number; dataBytes: number };
}

export interface MiniappSettings {
  wallpaper: MiniappWallpaper;
  /** App order (app ids): the Store's and Home widgets' order. */
  order: string[];
  /**
   * The miniapps screen as arranged by hand: tiles in order. An app icon is its id, the two
   * built-in icons are `store` and `wallpaper`, a widget is `widget:<app id>` (or `widget:clock`),
   * a folder is `folder:<folder id>`. null until first arranged (the client then shows its default).
   */
  layout: string[] | null;
  /** Folders on the miniapps screen, by id: a name and the icons inside (app ids, `store`...). */
  folders: Record<string, MiniappFolder>;
}

export interface MiniappFolder {
  name: string;
  apps: string[];
}

/** One miniapp's place on this account (apps themselves live in client/miniapps/). */
export interface MiniappInstall {
  enabled: boolean;
  /** Its widget is shown on Home. */
  onHome: boolean;
  /** It has saved data (kept while disabled, until deleted in the Store). */
  hasData: boolean;
  updatedAt: string;
  /**
   * What the owner decided about the app's permissions beyond the normal tier, as a phone asks
   * (normal ones need no answer). Cleared when the app is taken off the screen.
   */
  consent: MiniappConsent;
  /** What the owner picked for it to read with `documents.read` (ids of their own items). */
  documentScope: MiniappDocumentScope;
}

/** Folders (with everything inside them) and single files an app may read. */
export interface MiniappDocumentScope {
  folders: string[];
  files: string[];
}

/** The owner's answer per permission; a permission with no answer hasn't been asked yet. */
export type MiniappConsent = Partial<Record<MiniappPermission, 'granted' | 'denied'>>;

export interface MiniappState {
  settings: MiniappSettings;
  apps: Record<string, MiniappInstall>;
  /** Review decisions by app id (apps with none are waiting for their first review). */
  catalog: Record<string, MiniappCatalogEntry>;
  /** The signed-in account may review apps (admin roles; decided in permissions.ts). */
  canReview: boolean;
  /** Each permission's tier (only `normal` ones work without the owner's consent). */
  tiers: Record<MiniappPermission, MiniappPermissionTier>;
}

// ---------------------------------------------------------------- Miniapp permissions
/**
 * What a miniapp may do, like an operating system's permissions. Each belongs to a tier:
 * - `normal`: inside the app's own box (its data, its icon, its widget).
 * - `sensitive`: reads something about the owner from outside the app.
 * - `system`: reads what the site records about itself (other apps, time spent).
 * - `kernel`: reaches into other apps and changes them.
 * The list and the rules are in server/src/permissions.ts (`MINIAPP_PERMISSIONS`).
 */
export type MiniappPermission =
  | 'app.storage'
  | 'app.widget'
  | 'app.badge'
  | 'app.liveIcon'
  | 'app.fullScreen'
  | 'app.notify'
  | 'app.internet'
  | 'account.profile'
  | 'system.apps'
  | 'app.files'
  | 'system.usage.miniapps'
  | 'system.storage'
  | 'kernel.appData'
  | 'kernel.apps'
  | 'kernel.permissions'
  | 'documents.read'
  | 'documents.all'
  | 'system.wallpaper';

export type MiniappPermissionTier = 'normal' | 'sensitive' | 'system' | 'kernel';

export interface MiniappPermissionInfo {
  id: MiniappPermission;
  tier: MiniappPermissionTier;
  /** "Save its own data". */
  label: string;
  /** What granting it allows, in a sentence or two. */
  description: string;
  /**
   * Special access (`documents.all`): turning it on asks once more, with a warning and a short
   * wait before Allow can be pressed.
   */
  special?: boolean;
}

/**
 * - `published`: in the Store with the permissions granted.
 * - `rejected`: turned down at review (never published, or a new version turned down while
 *   the earlier approval stays in force: see `version`).
 * - `unpublished`: taken out of the Store (and off every screen) by the reviewer.
 */
export type MiniappReviewStatus = 'published' | 'rejected' | 'unpublished';

/** What everyone sees of a review: enough to know whether an app may run, and with what. */
export interface MiniappCatalogEntry {
  status: MiniappReviewStatus;
  /** The version approved (null if no version ever was). */
  version: string | null;
  /** What that version asked for. */
  requested: MiniappPermission[];
  /** What was granted (only these work, whatever the app asks for). */
  granted: MiniappPermission[];
  reviewedAt: string;
  /** The version the last decision was about (a turned-down update differs from `version`). */
  decidedVersion: string;
  /**
   * A system app (Settings, Storage): once published it is on every screen without being got
   * from the Store, and it can't be removed.
   */
  system?: boolean;
  /**
   * The web addresses (host names) it may reach with `app.internet`, as approved in Review
   * (present only when that permission was granted).
   */
  hosts?: string[];
}

/** What the app said about itself when it was reviewed. */
export interface MiniappManifestSnapshot {
  name: string;
  version: string;
  description: string;
  category: string;
  author: string;
  /** Why it asks for each permission, in its own words. */
  reasons: Partial<Record<MiniappPermission, string>>;
  /** SHA-256 of its source files when reviewed (shows code changed under the same version). */
  fingerprint: string | null;
  /** It says it is a system app (pre-installed, can't be removed). */
  system?: boolean;
  /** Permissions it can't work without (asked at first launch; no means not opening it). */
  required?: MiniappPermission[];
  /** Permissions asked only when the feature using them is first used, never at launch. */
  askWhenUsed?: MiniappPermission[];
  /** Host names it talks to with `app.internet` (`pro-api.example.com`). */
  hosts?: string[];
}

export interface MiniappReviewEvent {
  at: string;
  /** Who decided (user id). */
  by: string;
  action: 'published' | 'rejected' | 'unpublished' | 'permissions';
  version: string;
  granted: MiniappPermission[];
  note: string;
}

/** The full record of an app's review (reviewers only). */
export interface MiniappReview extends MiniappCatalogEntry {
  appId: string;
  note: string;
  manifest: MiniappManifestSnapshot;
  history: MiniappReviewEvent[];
}

export interface MiniappReviewDecision {
  action: 'publish' | 'reject' | 'unpublish';
  manifest: MiniappManifestSnapshot;
  requested: MiniappPermission[];
  /** For `publish`: what to grant (a subset of `requested`). */
  granted: MiniappPermission[];
  note: string;
}

/** What a web address answered an app (`app.internet`), relayed by the server. */
export interface MiniappInternetResponse {
  status: number;
  /** Its `Content-Type` (empty when it sent none). */
  contentType: string;
  /** The answer as text (UTF-8), at most 1 MB. */
  body: string;
}

/** A miniapp's own saved data: any JSON it chooses. */
export interface MiniappData {
  data: unknown;
  /** Increments on every save; send it back to detect saves from another device. */
  rev: number;
  updatedAt: string | null;
}
