export function verifiedInvitationEmailMatches(
  emailVerified: boolean,
  signedInEmail: string,
  invitationEmail: string,
): boolean {
  return (
    emailVerified &&
    signedInEmail.trim().toLowerCase() === invitationEmail.trim().toLowerCase()
  );
}
