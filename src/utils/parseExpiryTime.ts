/** Cross-platform date parser that accepts the space-separated form Safari rejects. */
export const parseExpiryTime = (dateStr?: string | null): number | null => {
  if (!dateStr) return null;
  try {
    const formatted = typeof dateStr === 'string' ? dateStr.replace(' ', 'T') : dateStr;
    const time = new Date(formatted).getTime();
    return isNaN(time) ? null : time;
  } catch {
    return null;
  }
};
