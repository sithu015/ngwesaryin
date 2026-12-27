/** Master admin email. Firestore rules still hardcode the same address. */
export const MASTER_ADMIN_EMAIL = (
  (import.meta.env.VITE_MASTER_ADMIN_EMAIL as string | undefined) ||
  'khunthanshwe@gmail.com'
).trim().toLowerCase();

export function isMasterAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return email.trim().toLowerCase() === MASTER_ADMIN_EMAIL;
}
