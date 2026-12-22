"use client";

import { useEffect, useState } from "react";

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Today's UTC date, refreshed every minute so long-open pages roll over at midnight. */
export function useToday(): string {
  const [today, setToday] = useState(todayIso);
  useEffect(() => {
    const timer = setInterval(() => setToday(todayIso()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return today;
}
