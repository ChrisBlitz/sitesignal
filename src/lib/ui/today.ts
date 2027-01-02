/** "Mon, Jan 5" in Eastern time, for the top bar. */
export const todayLabel = () =>
  new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date());
