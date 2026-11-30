export interface ModerationAccessInput {
  authenticated: boolean;
  isAdmin: boolean;
  permissions: readonly string[];
}

export interface ModerationCapabilities {
  canOpen: boolean;
  canBan: boolean;
  canDeleteMessages: boolean;
  canReviewDmReports: boolean;
  canViewBans: boolean;
  canViewChatMutes: boolean;
  canViewAudit: boolean;
}

export function getModerationCapabilities(input: ModerationAccessInput): ModerationCapabilities {
  const canBan = input.authenticated && (input.isAdmin || input.permissions.includes("ban"));
  const canDeleteMessages = input.authenticated && (input.isAdmin || input.permissions.includes("deleteMessages"));
  const canReviewDmReports = input.authenticated && input.isAdmin;
  const canViewBans = input.authenticated && input.isAdmin;
  const canViewAudit = input.authenticated && input.isAdmin;

  return {
    canOpen: canBan || canDeleteMessages,
    canBan,
    canDeleteMessages,
    canReviewDmReports,
    canViewBans,
    canViewChatMutes: canBan,
    canViewAudit,
  };
}
