// SPDX-License-Identifier: AGPL-3.0-only

export {
  DONE_LINE,
  TICKET_ENV,
  TICKET_TTL_MS,
  authzDir,
  canonicalArgv,
  insideClaudeCode,
  managementAction,
  mintTicket,
  openTerminal,
  parseSlashPrompt,
  processAncestry,
  requireUserAuthority,
  runAsUser,
  slashFor,
  slashToCli,
  splitArguments,
} from './user-authority/authority.js';
export {
  beginRemoval,
  commitRemoval,
  failRemoval,
  finishRemoval,
  markRemovalCleanupStarted,
  startRemovalHeartbeat,
  stopRemovalHeartbeat,
} from './user-authority/removal.js';
export {
  applyManagement,
  handleManagementPrompt,
  isManagementPrompt,
} from './user-authority/remaining-steps.js';
