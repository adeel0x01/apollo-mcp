import type { AnyCapabilityDefinition } from '../types.js';
import { accountCapabilities } from './accounts.js';
import { adminCapabilities } from './admin.js';
import { contactCapabilities } from './contacts.js';
import { dealCapabilities } from './deals.js';
import { labelCapabilities } from './labels.js';
import { organizationCapabilities } from './organizations.js';
import { peopleCapabilities } from './people.js';
import { sequenceCapabilities } from './sequences.js';
import { taskCapabilities } from './tasks.js';

export {
  accountCapabilities,
  adminCapabilities,
  contactCapabilities,
  dealCapabilities,
  labelCapabilities,
  organizationCapabilities,
  peopleCapabilities,
  sequenceCapabilities,
  taskCapabilities,
};

export const allCapabilityDefinitions: readonly AnyCapabilityDefinition[] = Object.freeze([
  ...peopleCapabilities,
  ...organizationCapabilities,
  ...contactCapabilities,
  ...accountCapabilities,
  ...sequenceCapabilities,
  ...dealCapabilities,
  ...taskCapabilities,
  ...adminCapabilities,
  ...labelCapabilities,
] as AnyCapabilityDefinition[]);
