import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Closes requests whose start date passed without an answer (see loans.expireStaleRequests).
crons.daily("expire stale requests", { hourUTC: 0, minuteUTC: 5 }, internal.loans.expireStaleRequests, {});

export default crons;
