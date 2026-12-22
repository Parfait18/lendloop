// Shared by the Convex backend and the Next.js UI (pure TypeScript, no runtime deps).

export const CATEGORIES = [
  "power_tools",
  "hand_tools",
  "garden",
  "kitchen",
  "camping",
  "cleaning",
  "other",
] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABELS: Record<Category, string> = {
  power_tools: "Power tools",
  hand_tools: "Hand tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  cleaning: "Cleaning",
  other: "Other",
};

export const CONDITIONS = ["like_new", "good", "fair", "worn"] as const;
export type Condition = (typeof CONDITIONS)[number];

export const CONDITION_LABELS: Record<Condition, string> = {
  like_new: "Like new",
  good: "Good",
  fair: "Fair",
  worn: "Worn but works",
};

export const LOAN_STATUSES = ["requested", "approved", "declined", "cancelled", "returned", "expired"] as const;
export type LoanStatus = (typeof LOAN_STATUSES)[number];

export const LIMITS = {
  toolNameMax: 80,
  descriptionMax: 500,
  maxLoanDays: 30,
  maxDaysAhead: 90,
  maxActiveListingsPerUser: 50,
  maxOpenRequestsPerUser: 10,
  /** Rolling 24 h cap on new requests, whatever their status: cancelling does not reset it. */
  maxRequestsPerDay: 20,
  publicListSize: 50,
  pageSizeMax: 50,
} as const;

export const NOTIFICATION_MAX_ATTEMPTS = 5;
