export const ACTIVE_MEMBERS = "members m JOIN users u ON u.id = m.user_id AND u.active = 1";

export const DIRECT_PAIRS = `members m JOIN conversations c ON c.id = m.conversation_id AND c.kind = 'direct'
  JOIN members o ON o.conversation_id = c.id AND o.user_id <> m.user_id`;

export const allHavePins = (people: string): string =>
  `NOT EXISTS (SELECT 1 FROM json_each(${people}) p WHERE NOT EXISTS (SELECT 1 FROM histories h WHERE h.user_id = p.value AND h.has_pin = 1))`;

export const isMember = (conversation: string, user: string): string => `EXISTS (SELECT 1 FROM members WHERE conversation_id = ${conversation} AND user_id = ${user})`;

export const isActiveMember = (conversation: string, user: string): string => `EXISTS (SELECT 1 FROM ${ACTIVE_MEMBERS} WHERE m.conversation_id = ${conversation} AND m.user_id = ${user})`;

export const blockedIn = (conversation: string, user: string): string => `(${conversation}.kind = 'direct' AND EXISTS (
  SELECT 1 FROM members p JOIN blocks b ON (b.user_id = p.user_id AND b.blocked_id = ${user}) OR (b.user_id = ${user} AND b.blocked_id = p.user_id)
  WHERE p.conversation_id = ${conversation}.id))`;
